// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

// Purpose: tests for MarketStateRegistry — registration, keeper/operator
// separation, two-step transfer, pause. Spec §8, §25, §26, §28.4.

import {Test} from "forge-std/Test.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {MarketStateRegistry} from "../../../src/hooks/dynamic-market/MarketStateRegistry.sol";
import {IMarketStateRegistry as I} from "../../../src/hooks/dynamic-market/IMarketStateRegistry.sol";
import {MarketErrors} from "../../../src/hooks/dynamic-market/MarketErrors.sol";

contract MarketStateRegistryTest is Test {
    MarketStateRegistry registry;

    address operator = makeAddr("operator");
    address keeper = makeAddr("keeper");
    address stranger = makeAddr("stranger");

    PoolId constant POOL = PoolId.wrap(bytes32(uint256(1)));
    PoolId constant OTHER = PoolId.wrap(bytes32(uint256(2)));

    uint64 kickoff;

    function setUp() public {
        vm.warp(1_000_000);
        kickoff = uint64(block.timestamp + 1 days);
        registry = new MarketStateRegistry(operator, keeper);
    }

    function _register(PoolId id) internal {
        vm.prank(operator);
        registry.registerPool(id, kickoff, kickoff + 4 hours, true, 6, false);
    }

    // ─── Construction ────────────────────────────────────────────────────

    function test_rolesAreSetAndDistinct() public view {
        assertEq(registry.operator(), operator);
        assertEq(registry.keeper(), keeper);
        assertTrue(registry.operator() != registry.keeper(), "spec 25 requires separate roles");
    }

    function test_constructorRejectsZeroAddresses() public {
        vm.expectRevert(MarketErrors.ZeroAddress.selector);
        new MarketStateRegistry(address(0), keeper);
        vm.expectRevert(MarketErrors.ZeroAddress.selector);
        new MarketStateRegistry(operator, address(0));
    }

    // ─── Registration (§8) ───────────────────────────────────────────────

    function test_registerStoresState() public {
        _register(POOL);
        I.MarketState memory s = registry.marketState(POOL);
        assertTrue(s.registered);
        assertEq(s.kickoffTimestamp, kickoff);
        assertTrue(s.yesIsToken0);
        assertEq(s.outcomeDecimals, 6);
        assertEq(uint8(s.eventState), uint8(I.EventState.PRE_GAME));
        assertEq(s.lastUpdate, 0, "never written by the keeper yet");
    }

    /// @dev D-105: the season flag is a registration fact, written once.
    function test_registerStoresTheSeasonFlagAndEmitsIt() public {
        _register(POOL);
        assertFalse(registry.marketState(POOL).playoffs, "regular season by default in this suite");

        vm.expectEmit(true, false, false, true);
        emit I.PoolRegistered(OTHER, kickoff, false, 6, true);
        vm.prank(operator);
        registry.registerPool(OTHER, kickoff, kickoff + 4 hours, false, 6, true);
        assertTrue(registry.marketState(OTHER).playoffs, "playoff pool records the flag");
    }

    function test_unregisteredPoolReadsFalse() public view {
        assertFalse(registry.isRegistered(POOL));
    }

    function test_onlyOperatorMayRegister() public {
        vm.prank(keeper);
        vm.expectRevert(MarketErrors.NotOperator.selector);
        registry.registerPool(POOL, kickoff, kickoff + 4 hours, true, 6, false);
    }

    function test_cannotRegisterTwice() public {
        _register(POOL);
        vm.prank(operator);
        vm.expectRevert(MarketErrors.PoolAlreadyRegistered.selector);
        registry.registerPool(POOL, kickoff, kickoff + 4 hours, true, 6, false);
    }

    function test_cannotRegisterKickoffInPast() public {
        vm.prank(operator);
        vm.expectRevert(MarketErrors.KickoffInPast.selector);
        registry.registerPool(POOL, uint64(block.timestamp), kickoff, true, 6, false);
    }

    function test_marketStateRevertsForUnregisteredPool() public {
        vm.expectRevert(MarketErrors.PoolNotRegistered.selector);
        registry.marketState(POOL);
    }

    /// @dev Spec §25: the keeper must not be able to move a kickoff timestamp
    ///      after registration — that would defeat the §6 freeze.
    function test_registryExposesNoKickoffSetter() public {
        _register(POOL);
        I.MarketState memory before = registry.marketState(POOL);
        vm.prank(keeper);
        registry.updateMarket(POOL, 4300, 9100, I.EventState.LIVE);
        assertEq(registry.marketState(POOL).kickoffTimestamp, before.kickoffTimestamp);
    }

    // ─── Keeper writes (§4.1, §28.4) ─────────────────────────────────────

    function test_keeperWritesThreeFieldsAndStampsTime() public {
        _register(POOL);
        vm.prank(keeper);
        registry.updateMarket(POOL, 4300, 9100, I.EventState.LIVE);

        I.MarketState memory s = registry.marketState(POOL);
        assertEq(s.modelProbability, 4300);
        assertEq(s.confidence, 9100);
        assertEq(uint8(s.eventState), uint8(I.EventState.LIVE));
        assertEq(s.lastUpdate, uint64(block.timestamp));
    }

    function test_onlyKeeperMayUpdate() public {
        _register(POOL);
        vm.prank(operator);
        vm.expectRevert(MarketErrors.NotKeeper.selector);
        registry.updateMarket(POOL, 4300, 9100, I.EventState.LIVE);
    }

    function test_updateRequiresRegistration() public {
        vm.prank(keeper);
        vm.expectRevert(MarketErrors.PoolNotRegistered.selector);
        registry.updateMarket(POOL, 4300, 9100, I.EventState.LIVE);
    }

    function test_rejectsProbabilityAboveTenThousandBps() public {
        _register(POOL);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(MarketErrors.ProbabilityOutOfRange.selector, 10_001));
        registry.updateMarket(POOL, 10_001, 9100, I.EventState.LIVE);
    }

    function test_rejectsConfidenceAboveTenThousandBps() public {
        _register(POOL);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(MarketErrors.ConfidenceOutOfRange.selector, 10_001));
        registry.updateMarket(POOL, 4300, 10_001, I.EventState.LIVE);
    }

    function test_acceptsBoundaryValues() public {
        _register(POOL);
        vm.prank(keeper);
        registry.updateMarket(POOL, 0, 0, I.EventState.PRE_GAME);
        vm.prank(keeper);
        registry.updateMarket(POOL, 10_000, 10_000, I.EventState.CRITICAL);
        assertEq(registry.marketState(POOL).modelProbability, 10_000);
    }

    function test_keeperCannotPause() public {
        _register(POOL);
        vm.prank(keeper);
        vm.expectRevert(MarketErrors.NotOperator.selector);
        registry.setPaused(POOL, true);
    }

    // ─── Pause (§24) ─────────────────────────────────────────────────────

    function test_operatorPausesAndUnpausesOnePool() public {
        _register(POOL);
        _register(OTHER);
        vm.prank(operator);
        registry.setPaused(POOL, true);
        assertTrue(registry.marketState(POOL).paused);
        assertFalse(registry.marketState(OTHER).paused, "pause must be per pool");

        vm.prank(operator);
        registry.setPaused(POOL, false);
        assertFalse(registry.marketState(POOL).paused);
    }

    function test_globalPauseIsSeparateAndOperatorOnly() public {
        assertFalse(registry.globalPaused());
        vm.prank(stranger);
        vm.expectRevert(MarketErrors.NotOperator.selector);
        registry.setGlobalPaused(true);

        vm.prank(operator);
        registry.setGlobalPaused(true);
        assertTrue(registry.globalPaused());
    }

    // ─── Two-step operator transfer (§26) ────────────────────────────────

    function test_transferRequiresProposeThenAccept() public {
        address next = makeAddr("next");
        vm.prank(operator);
        registry.proposeOperator(next);
        assertEq(registry.operator(), operator, "not yet transferred");
        assertEq(registry.pendingOperator(), next);

        vm.prank(next);
        registry.acceptOperator();
        assertEq(registry.operator(), next);
        assertEq(registry.pendingOperator(), address(0), "pending must clear");
    }

    function test_onlyOperatorMayPropose() public {
        vm.prank(stranger);
        vm.expectRevert(MarketErrors.NotOperator.selector);
        registry.proposeOperator(stranger);
    }

    function test_onlyPendingOperatorMayAccept() public {
        address next = makeAddr("next");
        vm.prank(operator);
        registry.proposeOperator(next);

        vm.prank(stranger);
        vm.expectRevert(MarketErrors.NotPendingOperator.selector);
        registry.acceptOperator();
    }

    /// @dev The point of two steps: a typo'd address cannot take the role,
    ///      because it has to act to claim it.
    function test_mistypedProposalCanBeOverwritten() public {
        vm.prank(operator);
        registry.proposeOperator(makeAddr("typo"));
        address right = makeAddr("right");
        vm.prank(operator);
        registry.proposeOperator(right);
        assertEq(registry.pendingOperator(), right);

        vm.prank(right);
        registry.acceptOperator();
        assertEq(registry.operator(), right);
    }

    function test_proposeRejectsZeroAddress() public {
        vm.prank(operator);
        vm.expectRevert(MarketErrors.ZeroAddress.selector);
        registry.proposeOperator(address(0));
    }

    function test_operatorMayRotateKeeper() public {
        address newKeeper = makeAddr("newKeeper");
        vm.prank(operator);
        registry.setKeeper(newKeeper);
        assertEq(registry.keeper(), newKeeper);

        _register(POOL);
        vm.prank(keeper);
        vm.expectRevert(MarketErrors.NotKeeper.selector);
        registry.updateMarket(POOL, 1, 1, I.EventState.LIVE);
    }

    function test_keeperCannotRotateItself() public {
        vm.prank(keeper);
        vm.expectRevert(MarketErrors.NotOperator.selector);
        registry.setKeeper(stranger);
    }

    // ─── Review F-8: finality is one-way ────────────────────────────────

    function _write(I.EventState st) internal {
        vm.prank(keeper);
        registry.updateMarket(POOL, 5_000, 5_000, st);
    }

    function _expectTerminal(I.EventState from, I.EventState to) internal {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(MarketErrors.TerminalState.selector, uint8(from), uint8(to)));
        registry.updateMarket(POOL, 5_000, 5_000, to);
    }

    function test_F8_finalCannotBeReopenedByTheKeeper() public {
        _register(POOL);
        _write(I.EventState.LIVE);
        _write(I.EventState.FINAL);
        _expectTerminal(I.EventState.FINAL, I.EventState.LIVE);
        _expectTerminal(I.EventState.FINAL, I.EventState.PRE_GAME);
        _expectTerminal(I.EventState.FINAL, I.EventState.CRITICAL);
        _expectTerminal(I.EventState.FINAL, I.EventState.FINAL);
    }

    function test_F8_finalMovesOnlyToResolvedOrVoid_andThoseNeverChange() public {
        _register(POOL);
        _write(I.EventState.FINAL);
        _write(I.EventState.RESOLVED);
        for (uint8 i = 0; i <= uint8(I.EventState.VOID); i++) {
            _expectTerminal(I.EventState.RESOLVED, I.EventState(i));
        }
    }

    function test_F8_voidIsAbsorbing() public {
        _register(POOL);
        _write(I.EventState.LIVE);
        _write(I.EventState.VOID); // a live game can be voided
        for (uint8 i = 0; i <= uint8(I.EventState.VOID); i++) {
            _expectTerminal(I.EventState.VOID, I.EventState(i));
        }
    }

    function test_F8_nonTerminalStatesStillMoveFreely() public {
        _register(POOL);
        _write(I.EventState.LIVE);
        _write(I.EventState.PRE_GAME); // postponed back to pre-game
        _write(I.EventState.CRITICAL);
        _write(I.EventState.LIVE);
        _write(I.EventState.FINAL);
        assertEq(uint8(registry.marketState(POOL).eventState), uint8(I.EventState.FINAL));
    }

    /// Fuzz: whatever the keeper writes, a pool that reached FINAL never
    /// reads a tradeable state again.
    function testFuzz_F8_noPathBackFromFinal(uint8[8] memory writes) public {
        _register(POOL);
        _write(I.EventState.FINAL);
        for (uint256 i = 0; i < writes.length; i++) {
            uint8 st = writes[i] % 6;
            vm.prank(keeper);
            try registry.updateMarket(POOL, 5_000, 5_000, I.EventState(st)) {} catch {}
            uint8 now_ = uint8(registry.marketState(POOL).eventState);
            assertTrue(
                now_ == uint8(I.EventState.FINAL) || now_ == uint8(I.EventState.RESOLVED)
                    || now_ == uint8(I.EventState.VOID),
                "a finished pool became tradeable"
            );
        }
    }
}
