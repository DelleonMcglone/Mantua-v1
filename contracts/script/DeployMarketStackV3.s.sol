// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {HookMiner} from "../src/lib/HookMiner.sol";
import {DynamicMarketHook} from "../src/hooks/dynamic-market/DynamicMarketHook.sol";
import {MarketStateRegistry} from "../src/hooks/dynamic-market/MarketStateRegistry.sol";
import {IMarketStateRegistry} from "../src/hooks/dynamic-market/IMarketStateRegistry.sol";
import {OperatorRecovery} from "../src/hooks/dynamic-market/OperatorRecovery.sol";
import {SeederLiquidityRouter, IOperatorRecoveryPrimary} from "../src/markets/SeederLiquidityRouter.sol";

/// @title  DeployMarketStackV3
/// @notice Review F-8 + F-17: the market stack with one-way finality and
///         operator recovery. NOT RUN. The owner approves the deployment
///         manifest (docs/security/market-stack-v3-manifest.md) first.
///
///         It reuses the existing Dynamic Market PoolManager, MarketFactory,
///         Resolver and periphery. It deploys, in order:
///           1. MarketStateRegistry (operator = the deployer for one step,
///              keeper = KEEPER);
///           2. OperatorRecovery (primary = SEEDER, recovery = RECOVERY_KEY,
///              delay = RECOVERY_DELAY, default 72 h);
///           3. registry.proposeOperator(recovery); recovery.acceptOperatorSeat()
///              — the deployer keeps no role afterwards;
///           4. DynamicMarketHook at a mined CREATE2 address (bits 0x28C0);
///           5. SeederLiquidityRouter v3 (follows the recovery primary).
///
///   POOL_MANAGER=0xee196B3F83Fe6f57E074C399DBdeFe07e1407636 \
///   KEEPER=0x… SEEDER=0x77Cb5d60837FBbCb0d7Ea2fcb4C36FFaB26781ba RECOVERY_KEY=0x… \
///   forge script script/DeployMarketStackV3.s.sol --root contracts \
///     --rpc-url $ARC_RPC_URL --account mantua-deployer --broadcast
contract DeployMarketStackV3 is Script {
    address constant CREATE2_PROXY = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    uint256 constant ARC_MAINNET = 5042;
    /// The DM PoolManager the existing factory's markets pool on (H-009).
    address constant DM_POOL_MANAGER = 0xee196B3F83Fe6f57E074C399DBdeFe07e1407636;
    uint160 constant PERMISSIONS =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG;

    function run() external {
        IPoolManager manager = IPoolManager(vm.envAddress("POOL_MANAGER"));
        address keeper = vm.envAddress("KEEPER");
        address seeder = vm.envAddress("SEEDER");
        address recoveryKey = vm.envAddress("RECOVERY_KEY");
        uint256 delayRaw = vm.envOr("RECOVERY_DELAY", uint256(72 hours));
        require(delayRaw >= 48 hours && delayRaw <= 30 days, "delay outside 48 h .. 30 days");
        uint64 delay = uint64(delayRaw);
        require(block.chainid == ARC_MAINNET, "not Arc mainnet (chain 5042)");
        require(address(manager) == DM_POOL_MANAGER, "not the Dynamic Market PoolManager");
        require(address(manager).code.length > 0, "PoolManager has no code on this chain (wrong RPC?)");
        require(recoveryKey.code.length == 0, "the recovery key must be an offline EOA");
        require(keeper != seeder && keeper != recoveryKey && seeder != recoveryKey, "keys must differ");

        vm.startBroadcast();
        address deployer = msg.sender;
        require(deployer != seeder && deployer != keeper && deployer != recoveryKey, "deployer must hold no role");

        MarketStateRegistry registry = new MarketStateRegistry(deployer, keeper);
        OperatorRecovery recovery = new OperatorRecovery(registry, seeder, recoveryKey, delay);
        registry.proposeOperator(address(recovery));
        recovery.acceptOperatorSeat();

        bytes memory args = abi.encode(manager, IMarketStateRegistry(address(registry)));
        (address predicted, bytes32 salt) =
            HookMiner.find(CREATE2_PROXY, PERMISSIONS, type(DynamicMarketHook).creationCode, args);
        DynamicMarketHook hook = new DynamicMarketHook{salt: salt}(manager, IMarketStateRegistry(address(registry)));

        SeederLiquidityRouter router = new SeederLiquidityRouter(
            manager, IMarketStateRegistry(address(registry)), IOperatorRecoveryPrimary(address(recovery))
        );
        vm.stopBroadcast();

        require(address(hook) == predicted, "mined address mismatch");
        require(uint160(address(hook)) & Hooks.ALL_HOOK_MASK == PERMISSIONS, "permission bits wrong");
        require(registry.operator() == address(recovery), "recovery does not hold the seat");
        require(registry.pendingOperator() == address(0), "a pending operator is left");
        require(registry.keeper() == keeper, "keeper mismatch");
        require(recovery.primary() == seeder && recovery.recovery() == recoveryKey, "recovery keys mismatch");
        require(recovery.delay() == delay, "delay mismatch");
        require(router.seeder() == seeder, "router does not follow the primary");

        console2.log("MarketStateRegistry  ", address(registry));
        console2.log("OperatorRecovery     ", address(recovery));
        console2.log("DynamicMarketHook    ", address(hook));
        console2.log("SeederLiquidityRouter", address(router));
        console2.log("hook salt            ", vm.toString(salt));
    }
}
