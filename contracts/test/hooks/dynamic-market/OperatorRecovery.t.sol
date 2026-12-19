// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

// Review F-17 — the operator recovery path, against the real registry.
// Not deployed; these tests are the evidence the owner decides on.

import {Test} from "forge-std/Test.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {MarketStateRegistry} from "../../../src/hooks/dynamic-market/MarketStateRegistry.sol";
import {MarketErrors} from "../../../src/hooks/dynamic-market/MarketErrors.sol";
import {OperatorRecovery} from "../../../src/hooks/dynamic-market/OperatorRecovery.sol";

contract OperatorRecoveryTest is Test {
    MarketStateRegistry registry;
    OperatorRecovery rec;

    address seeder = makeAddr("seeder"); // today's operator and the primary
    address keeper = makeAddr("keeper");
    address offline = makeAddr("offline"); // the recovery key
    address stranger = makeAddr("stranger");
    address newPrimary = makeAddr("newPrimary");

    PoolId constant POOL = PoolId.wrap(bytes32(uint256(1)));
    uint64 constant DELAY = 72 hours;

    function setUp() public {
        vm.warp(1_000_000);
        registry = new MarketStateRegistry(seeder, keeper);
        rec = new OperatorRecovery(registry, seeder, offline, DELAY);
        // The migration: today's operator proposes the contract, which accepts.
        vm.prank(seeder);
        registry.proposeOperator(address(rec));
        rec.acceptOperatorSeat();
    }

    function _register() internal {
        vm.prank(seeder);
        rec.registerPool(POOL, uint64(block.timestamp + 1 days), uint64(block.timestamp + 2 days), true, 6, false);
    }

    function test_takesTheSeatAndThePrimaryRunsTheSeedingFlow() public {
        assertEq(registry.operator(), address(rec));
        _register();
        assertTrue(registry.isRegistered(POOL));
        vm.startPrank(seeder);
        rec.setPaused(POOL, true);
        rec.setPaused(POOL, false);
        rec.setGlobalPaused(true);
        rec.setGlobalPaused(false);
        vm.stopPrank();
    }

    /// Re-check D-2: only the recovery key sets the keeper, after the delay.
    function test_keeperChangesOnlyThroughTheRecoveryKeyAfterTheDelay_D2() public {
        (bool ok,) = address(rec).call(abi.encodeWithSignature("setKeeper(address)", stranger));
        assertFalse(ok, "no direct setKeeper for anyone");
        vm.prank(seeder);
        vm.expectRevert(OperatorRecovery.NotRecovery.selector);
        rec.initiate(OperatorRecovery.Kind.SetKeeper, stranger);
        vm.prank(offline);
        rec.initiate(OperatorRecovery.Kind.SetKeeper, stranger);
        vm.warp(block.timestamp + DELAY - 1);
        vm.expectRevert(OperatorRecovery.NotReady.selector);
        rec.complete();
        vm.warp(block.timestamp + 1);
        rec.complete();
        assertEq(registry.keeper(), stranger);
    }

    function test_noPoolRegistrationWhileLocked_D7() public {
        vm.prank(offline);
        rec.emergencyPause();
        vm.prank(seeder);
        vm.expectRevert(OperatorRecovery.Locked.selector);
        rec.registerPool(POOL, uint64(block.timestamp + 1 days), uint64(block.timestamp + 2 days), true, 6, false);
    }

    function test_theOldOperatorKeyHasNoDirectPowerAfterTheMove() public {
        vm.prank(seeder);
        vm.expectRevert(MarketErrors.NotOperator.selector);
        registry.setGlobalPaused(true);
    }

    function test_constructorRefusesAShortDelayOrZeroOrSharedKeys() public {
        vm.expectRevert(OperatorRecovery.DelayTooShort.selector);
        new OperatorRecovery(registry, seeder, offline, 47 hours);
        vm.expectRevert(OperatorRecovery.ZeroAddress.selector);
        new OperatorRecovery(registry, address(0), offline, DELAY);
        vm.expectRevert(OperatorRecovery.ZeroAddress.selector);
        new OperatorRecovery(registry, seeder, seeder, DELAY);
    }

    function test_rolesAreSeparate() public {
        vm.prank(stranger);
        vm.expectRevert(OperatorRecovery.NotPrimary.selector);
        rec.setGlobalPaused(true);
        vm.prank(seeder);
        vm.expectRevert(OperatorRecovery.NotRecovery.selector);
        rec.emergencyPause();
        vm.prank(seeder);
        vm.expectRevert(OperatorRecovery.NotRecovery.selector);
        rec.initiate(OperatorRecovery.Kind.RotateRecovery, stranger);
    }

    function test_emergencyPauseStopsEverythingAndLocksThePrimaryOut() public {
        _register();
        vm.prank(offline);
        rec.emergencyPause();
        assertTrue(registry.globalPaused());
        vm.startPrank(seeder);
        vm.expectRevert(OperatorRecovery.Locked.selector);
        rec.setGlobalPaused(false);
        vm.expectRevert(OperatorRecovery.Locked.selector);
        rec.setPaused(POOL, false);
        rec.setPaused(POOL, true); // pausing stays allowed
        vm.stopPrank();
        vm.prank(offline);
        rec.releaseLock();
        assertTrue(registry.globalPaused(), "releasing the lock unpauses nothing");
        vm.prank(seeder);
        rec.setGlobalPaused(false);
        assertFalse(registry.globalPaused());
    }

    function test_replacesACompromisedPrimaryAfterTheDelay() public {
        vm.startPrank(offline);
        rec.emergencyPause();
        rec.initiate(OperatorRecovery.Kind.ReplacePrimary, newPrimary);
        vm.stopPrank();
        // The compromised primary cannot cancel while locked.
        vm.prank(seeder);
        vm.expectRevert(OperatorRecovery.Locked.selector);
        rec.cancel();
        vm.expectRevert(OperatorRecovery.NotReady.selector);
        rec.complete();
        vm.warp(block.timestamp + DELAY);
        rec.complete();
        assertEq(rec.primary(), newPrimary);
        vm.prank(seeder);
        vm.expectRevert(OperatorRecovery.NotPrimary.selector);
        rec.setPaused(POOL, true);
        vm.prank(offline);
        rec.releaseLock();
        vm.prank(newPrimary);
        rec.setGlobalPaused(false);
        assertFalse(registry.globalPaused());
    }

    function test_thePrimaryCanStopAMistakeWhenNotLocked() public {
        vm.prank(offline);
        rec.initiate(OperatorRecovery.Kind.ReplacePrimary, newPrimary);
        vm.prank(stranger);
        vm.expectRevert(OperatorRecovery.NotPrimary.selector);
        rec.cancel();
        vm.prank(seeder);
        rec.cancel();
        vm.warp(block.timestamp + DELAY);
        vm.expectRevert(OperatorRecovery.NothingPending.selector);
        rec.complete();
        assertEq(rec.primary(), seeder);
    }

    function test_oneChangeAtATime() public {
        vm.startPrank(offline);
        rec.initiate(OperatorRecovery.Kind.ReplacePrimary, newPrimary);
        vm.expectRevert(OperatorRecovery.AlreadyPending.selector);
        rec.initiate(OperatorRecovery.Kind.HandOverSeat, stranger);
        vm.stopPrank();
    }

    function test_handsTheSeatOnOnlyAfterTheDelayAndTheTargetMustAccept() public {
        address next = makeAddr("nextStackOperator");
        vm.prank(offline);
        rec.initiate(OperatorRecovery.Kind.HandOverSeat, next);
        vm.warp(block.timestamp + DELAY - 1);
        vm.expectRevert(OperatorRecovery.NotReady.selector);
        rec.complete();
        vm.warp(block.timestamp + 1);
        rec.complete();
        assertEq(registry.pendingOperator(), next);
        assertEq(registry.operator(), address(rec), "two-step: the seat moves only when accepted");
        vm.prank(next);
        registry.acceptOperator();
        assertEq(registry.operator(), next);
    }

    function test_thePrimaryCannotMoveTheSeatOrTheRecoveryKey() public {
        // No forwarding function exists for proposeOperator or arbitrary calls;
        // the only seat move is `complete()` of a recovery-key initiation.
        (bool ok,) = address(rec).call(abi.encodeWithSignature("proposeOperator(address)", stranger));
        assertFalse(ok);
        (ok,) = address(rec).call(abi.encodeWithSignature("execute(address,bytes)", address(registry), ""));
        assertFalse(ok);
        assertEq(rec.recovery(), offline);
    }

    function test_theRecoveryKeyRotatesOnlyAfterTheDelay_N4() public {
        address fresh = makeAddr("freshOffline");
        vm.prank(offline);
        rec.initiate(OperatorRecovery.Kind.RotateRecovery, fresh);
        // Not yet: the old key still rules, the new one has no power.
        vm.prank(fresh);
        vm.expectRevert(OperatorRecovery.NotRecovery.selector);
        rec.emergencyPause();
        vm.warp(block.timestamp + DELAY);
        rec.complete();
        assertEq(rec.recovery(), fresh);
        vm.prank(offline);
        vm.expectRevert(OperatorRecovery.NotRecovery.selector);
        rec.emergencyPause();
        vm.prank(fresh);
        rec.emergencyPause();
        assertTrue(rec.locked());
    }

    function test_aStolenRecoveryKeysRotationCanBeStopped_N4() public {
        // A thief starts a rotation without locking: the primary cancels it.
        address thief = makeAddr("thief");
        vm.prank(offline);
        rec.initiate(OperatorRecovery.Kind.RotateRecovery, thief);
        vm.prank(seeder);
        rec.cancel();
        // A thief who locks first: the owner's own copy of the key cancels.
        vm.startPrank(offline);
        rec.emergencyPause();
        rec.initiate(OperatorRecovery.Kind.RotateRecovery, thief);
        rec.cancel();
        vm.stopPrank();
        vm.warp(block.timestamp + DELAY);
        vm.expectRevert(OperatorRecovery.NothingPending.selector);
        rec.complete();
        assertEq(rec.recovery(), offline);
    }

    function test_noChangeMayTargetTheOtherKey() public {
        vm.startPrank(offline);
        vm.expectRevert(OperatorRecovery.ZeroAddress.selector);
        rec.initiate(OperatorRecovery.Kind.RotateRecovery, seeder);
        vm.expectRevert(OperatorRecovery.ZeroAddress.selector);
        rec.initiate(OperatorRecovery.Kind.ReplacePrimary, offline);
        vm.stopPrank();
    }
}
