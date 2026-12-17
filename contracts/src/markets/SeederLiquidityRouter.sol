// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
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
///         No owner, no admin, no upgrade, no sweep. It holds no tokens
///         between calls; tokens sent to it by mistake stay here.
contract SeederLiquidityRouter is IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using SafeTransferLib for ERC20;
    using StateLibrary for IPoolManager;

    IPoolManager public immutable manager;
    IMarketStateRegistry public immutable registry;

    error NotOperator();
    error NotPoolManager();
    error NativeCurrencyUnsupported();
    error LiquidityMismatch();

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
    }

    constructor(IPoolManager _manager, IMarketStateRegistry _registry) {
        manager = _manager;
        registry = _registry;
    }

    /// @notice Add (liquidityDelta > 0) or remove (< 0) liquidity in a
    ///         position this router holds. Same arguments as v4's
    ///         `PoolModifyLiquidityTest.modifyLiquidity`.
    /// @return delta The caller's balance change (negative = paid in).
    function modifyLiquidity(PoolKey memory key, ModifyLiquidityParams memory params, bytes memory hookData)
        external
        returns (BalanceDelta delta)
    {
        if (msg.sender != registry.operator()) revert NotOperator();
        // Sorted currencies: only currency0 can be native.
        if (key.currency0.isAddressZero()) revert NativeCurrencyUnsupported();
        delta = abi.decode(manager.unlock(abi.encode(CallbackData(msg.sender, key, params, hookData))), (BalanceDelta));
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
