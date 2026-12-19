// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {SeederLiquidityRouter, IOperatorRecoveryPrimary} from "../src/markets/SeederLiquidityRouter.sol";
import {IMarketStateRegistry} from "../src/hooks/dynamic-market/IMarketStateRegistry.sol";

/// @title  DeploySeederLiquidityRouter
/// @notice R-1: the owned liquidity router for the seeder's pool liquidity
///         (docs/security/seeder-liquidity-router.md). Owner-run only:
///
///   POOL_MANAGER=0xee196B3F83Fe6f57E074C399DBdeFe07e1407636 \
///   REGISTRY=0xEA8c2f329E7eBD9a67FA7E502CEcc938bE3ec7a6 \
///   forge script script/DeploySeederLiquidityRouter.s.sol --root contracts \
///     --rpc-url $ARC_RPC_URL --account mantua-deployer --broadcast
///
///         Any account may deploy it: the router has no owner and trusts
///         only the registry's operator, read on every call. No role, no
///         funds and no existing contract change.
contract DeploySeederLiquidityRouter is Script {
    function run() external {
        IPoolManager manager = IPoolManager(vm.envAddress("POOL_MANAGER"));
        IMarketStateRegistry registry = IMarketStateRegistry(vm.envAddress("REGISTRY"));
        require(address(manager).code.length > 0, "PoolManager has no code on this chain (wrong RPC?)");
        require(address(registry).code.length > 0, "registry has no code on this chain (wrong RPC?)");
        address operator = registry.operator();
        require(operator != address(0), "registry has no operator");

        vm.startBroadcast();
        // Review F-17: the operator recovery contract, or zero for none.
        IOperatorRecoveryPrimary recovery = IOperatorRecoveryPrimary(vm.envOr("RECOVERY", address(0)));
        SeederLiquidityRouter router = new SeederLiquidityRouter(manager, registry, recovery);
        vm.stopBroadcast();

        require(address(router.manager()) == address(manager), "manager mismatch");
        require(address(router.registry()) == address(registry), "registry mismatch");
        console2.log("SeederLiquidityRouter", address(router));
        console2.log("  manager ", address(manager));
        console2.log("  registry", address(registry));
        console2.log("  operator (controls every position)", operator);
    }
}
