// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TransientStateLibrary} from "@uniswap/v4-core/src/libraries/TransientStateLibrary.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {ERC20} from "solmate/tokens/ERC20.sol";
import {SafeTransferLib} from "solmate/utils/SafeTransferLib.sol";
import {IMarketStateRegistry} from "../hooks/dynamic-market/IMarketStateRegistry.sol";

/// @title  SeederLiquidityRouter
/// @notice The only path for Mantua's seed liquidity into the dynamic-market
///         pools (R-1, docs/security/seeder-liquidity-router.md).
///
///         A v4 position belongs to the address that calls the PoolManager:
///         here, this router. v4's `PoolModifyLiquidityTest`, used before,
///         let ANY caller change the positions it holds and paid the
///         tokens to that caller, so anyone could withdraw the seed. This
///         router accepts calls only from the MarketStateRegistry's current
///         operator (the seeder), and pulls tokens from and pays tokens to
///         that operator only.
///
///         The operator is read from the registry on every call. A handover
///         (`proposeOperator` → `acceptOperator`) moves control of every
///         position with it, and nothing here can drift from the registry.
///
///         v2 (review F-1, docs/security/independent-review-2026-12-17.md):
///         every add carries a price guard. A pool is open to anyone between
///         its registration and the seed: anyone may `initialize` it at any
///         price, and in an empty pool a 1-unit swap moves the price for
///         free. So, inside the same unlock as the add, this router
///         initializes an uninitialized pool at the guard's target, moves an
///         empty pool (no active liquidity) back to the target with a 1-unit
///         swap, and then refuses the add unless the price is within the
///         guard's [min, max]. The seed can only ever land at the price the
///         operator chose.
///
///         No owner, no admin, no upgrade, no sweep. It holds no tokens
///         between calls; tokens sent to it by mistake stay here.
/// @notice The one read the router needs from the F-17 recovery contract.
interface IOperatorRecoveryPrimary {
    function primary() external view returns (address);
    function locked() external view returns (bool);
}

contract SeederLiquidityRouter is IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using SafeTransferLib for ERC20;
    using StateLibrary for IPoolManager;

    IPoolManager public immutable manager;
    IMarketStateRegistry public immutable registry;
    /// @notice Review F-17 / N2: the operator recovery contract, or zero.
    ///         When it holds the registry's operator seat, its `primary` (the
    ///         day-to-day seeder) controls the positions, and withdrawals pay
    ///         that primary. A completed recovery replaces the primary, so
    ///         custody of the seed follows the recovery key's decision.
    IOperatorRecoveryPrimary public immutable recovery;

    error NotOperator();
    error NotPoolManager();
    error NativeCurrencyUnsupported();
    error LiquidityMismatch();
    error BadPriceGuard();
    error PriceOutOfBounds(uint160 sqrtPriceX96, uint160 min, uint160 max);

    /// @notice The price an add may land at. `target` opens or re-centres an
    ///         empty pool; the add reverts unless the pool price is within
    ///         [min, max]. Ignored for removals.
    struct PriceGuard {
        uint160 target;
        uint160 min;
        uint160 max;
    }

    event LiquidityModified(
        PoolId indexed poolId,
        address indexed operator,
        int24 tickLower,
        int24 tickUpper,
        int256 liquidityDelta,
        bytes32 salt,
        BalanceDelta delta
    );

    struct CallbackData {
        address operator;
        PoolKey key;
        ModifyLiquidityParams params;
        bytes hookData;
        PriceGuard guard;
    }

    constructor(IPoolManager _manager, IMarketStateRegistry _registry, IOperatorRecoveryPrimary _recovery) {
        manager = _manager;
        registry = _registry;
        recovery = _recovery;
    }

    /// @notice Who may change the router's positions and receives what they
    ///         return: the registry operator, or, while the recovery contract
    ///         holds the operator seat, that contract's primary — and nobody
    ///         while its recovery key has locked it (re-check D-1: a stolen
    ///         primary must not drain the seed during the recovery delay).
    function seeder() public view returns (address) {
        address op = registry.operator();
        if (address(recovery) != address(0) && op == address(recovery)) {
            if (recovery.locked()) return address(0);
            return recovery.primary();
        }
        return op;
    }

    /// @notice Add (liquidityDelta > 0) or remove (< 0) liquidity in a
    ///         position this router holds. An add must carry a valid price
    ///         guard (min <= target <= max, all non-zero).
    /// @return delta The caller's balance change (negative = paid in), the
    ///         price-alignment swap included.
    function modifyLiquidity(
        PoolKey memory key,
        ModifyLiquidityParams memory params,
        bytes memory hookData,
        PriceGuard memory guard
    ) external returns (BalanceDelta delta) {
        if (msg.sender != seeder()) revert NotOperator();
        // Sorted currencies: only currency0 can be native.
        if (key.currency0.isAddressZero()) revert NativeCurrencyUnsupported();
        if (params.liquidityDelta > 0 && (guard.min == 0 || guard.min > guard.target || guard.target > guard.max)) {
            revert BadPriceGuard();
        }
        delta = abi.decode(
            manager.unlock(abi.encode(CallbackData(msg.sender, key, params, hookData, guard))), (BalanceDelta)
        );
        emit LiquidityModified(
            key.toId(), msg.sender, params.tickLower, params.tickUpper, params.liquidityDelta, params.salt, delta
        );
    }

    /// @dev Only the PoolManager, and only inside this router's own unlock
    ///      (the manager calls back the address that called `unlock`).
    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        if (msg.sender != address(manager)) revert NotPoolManager();
        CallbackData memory data = abi.decode(raw, (CallbackData));
        PoolId id = data.key.toId();
        if (data.params.liquidityDelta > 0) _guardPrice(id, data.key, data.guard, data.hookData);
        (uint128 before,,) = manager.getPositionInfo(
            id, address(this), data.params.tickLower, data.params.tickUpper, data.params.salt
        );
        (BalanceDelta delta,) = manager.modifyLiquidity(data.key, data.params, data.hookData);
        (uint128 afterLiquidity,,) = manager.getPositionInfo(
            id, address(this), data.params.tickLower, data.params.tickUpper, data.params.salt
        );
        if (int256(uint256(before)) + data.params.liquidityDelta != int256(uint256(afterLiquidity))) {
            revert LiquidityMismatch();
        }
        _clear(data.key.currency0, data.operator);
        _clear(data.key.currency1, data.operator);
        return abi.encode(delta);
    }

    /// @dev Open, or re-centre an empty pool, at the target, then require
    ///      the price within the guard. Runs inside this router's unlock, so
    ///      nothing can move the price between the check and the add.
    ///      Moving an empty pool trades only against out-of-range liquidity,
    ///      at prices between the current price and the target, so it never
    ///      trades at a worse price than the target; if out-of-range liquidity
    ///      stops it short, the bounds check refuses the add.
    function _guardPrice(PoolId id, PoolKey memory key, PriceGuard memory guard, bytes memory hookData) private {
        (uint160 price,,,) = manager.getSlot0(id);
        if (price == 0) {
            manager.initialize(key, guard.target);
        } else if (price != guard.target && manager.getLiquidity(id) == 0) {
            bool zeroForOne = guard.target < price;
            manager.swap(
                key, SwapParams({zeroForOne: zeroForOne, amountSpecified: -1, sqrtPriceLimitX96: guard.target}), hookData
            );
        }
        (price,,,) = manager.getSlot0(id);
        if (price < guard.min || price > guard.max) revert PriceOutOfBounds(price, guard.min, guard.max);
    }

    /// @dev Settle what the router owes the manager from the operator, or
    ///      take what the manager owes it straight to the operator. Reads the
    ///      manager's own ledger, so accrued fees are included.
    function _clear(Currency currency, address operator) private {
        int256 owed = TransientStateLibrary.currencyDelta(manager, address(this), currency);
        if (owed < 0) {
            manager.sync(currency);
            ERC20(Currency.unwrap(currency)).safeTransferFrom(operator, address(manager), uint256(-owed));
            manager.settle();
        } else if (owed > 0) {
            manager.take(currency, operator, uint256(owed));
        }
    }
}
