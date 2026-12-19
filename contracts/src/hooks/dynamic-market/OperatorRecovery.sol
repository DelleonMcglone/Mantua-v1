// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {MarketStateRegistry} from "./MarketStateRegistry.sol";

/// @title OperatorRecovery
/// @notice Review F-17 — a narrowly scoped recovery path for the
///         MarketStateRegistry operator seat. PREPARED AND TESTED ONLY: it is
///         not deployed, and moving the operator seat to it is the owner's
///         decision (docs/security/operator-recovery.md).
///
/// @dev This contract holds the registry's operator seat. Two keys use it:
///
///      - `primary` — the day-to-day operator (the Circle seeder wallet). It
///        can do only what the seeding flow needs: register pools, pause and
///        unpause pools, and the global pause. It cannot move the operator
///        seat, set the keeper, or change the recovery key. Router v3 lets it
///        move the seed, except while locked.
///      - `recovery` — an independently controlled OFFLINE key. It can stop
///        everything at once (`emergencyPause`, which also locks: while
///        locked the primary can pause but never unpause and never set the
///        keeper), and it can replace the primary or hand the operator seat
///        to a new address, each only after `delay` (at least 48 hours).
///
///      The primary can cancel a pending change unless the recovery key has
///      locked, so a mistaken change is easy to stop, and a compromised
///      primary cannot block its own replacement once the recovery key has
///      acted. The recovery key is the root of trust: a stolen recovery key
///      takes over after the delay unless someone holding it cancels (the
///      residual risk the doc records). Rotating the recovery key itself
///      waits the same delay (review N4).
contract OperatorRecovery {
    error NotPrimary();
    error NotRecovery();
    error ZeroAddress();
    error DelayTooShort();
    error Locked();
    error NothingPending();
    error NotReady();
    error AlreadyPending();

    enum Kind {
        None,
        ReplacePrimary,
        HandOverSeat,
        /// Review N4: the recovery key rotates only after the delay, and the
        /// rotation can be cancelled, so a stolen key cannot lock the owner
        /// out at once.
        RotateRecovery,
        /// Re-check D-2: the keeper is set only by the recovery key, after
        /// the delay. With one-way finality (F-8) a hostile keeper's writes
        /// cannot be undone, so a stolen primary must not be able to install
        /// one.
        SetKeeper
    }

    struct Pending {
        Kind kind;
        address target;
        uint64 readyAt;
    }

    /// @notice The shortest delay the contract accepts.
    uint64 public constant MIN_DELAY = 48 hours;

    MarketStateRegistry public immutable registry;
    uint64 public immutable delay;

    address public primary;
    address public recovery;
    /// @notice Set by `emergencyPause`; cleared only by the recovery key.
    bool public locked;
    Pending public pending;

    event PrimaryCall(bytes4 indexed selector);
    event EmergencyPaused(address indexed by);
    event LockReleased(address indexed by);
    event ChangeInitiated(Kind indexed kind, address indexed target, uint64 readyAt);
    event ChangeCancelled(Kind indexed kind, address indexed target, address indexed by);
    event ChangeCompleted(Kind indexed kind, address indexed target);
    event RecoveryKeyRotated(address indexed previous, address indexed next);

    modifier onlyPrimary() {
        if (msg.sender != primary) revert NotPrimary();
        _;
    }

    modifier onlyRecovery() {
        if (msg.sender != recovery) revert NotRecovery();
        _;
    }

    constructor(MarketStateRegistry registry_, address primary_, address recovery_, uint64 delay_) {
        if (address(registry_) == address(0) || primary_ == address(0) || recovery_ == address(0)) {
            revert ZeroAddress();
        }
        if (primary_ == recovery_) revert ZeroAddress();
        if (delay_ < MIN_DELAY) revert DelayTooShort();
        registry = registry_;
        primary = primary_;
        recovery = recovery_;
        delay = delay_;
    }

    /// @notice Take the operator seat once the current operator proposed this
    ///         contract. Anyone may call it: it only completes a handover the
    ///         operator already chose.
    function acceptOperatorSeat() external {
        registry.acceptOperator();
    }

    // ─── Primary: the seeding flow's calls, nothing more ────────────────

    function registerPool(
        PoolId poolId,
        uint64 kickoffTimestamp,
        uint64 resolutionTimestamp,
        bool yesIsToken0,
        uint8 outcomeDecimals,
        bool playoffs
    ) external onlyPrimary {
        if (locked) revert Locked();
        emit PrimaryCall(this.registerPool.selector);
        registry.registerPool(poolId, kickoffTimestamp, resolutionTimestamp, yesIsToken0, outcomeDecimals, playoffs);
    }

    function setPaused(PoolId poolId, bool paused) external onlyPrimary {
        if (locked && !paused) revert Locked();
        emit PrimaryCall(this.setPaused.selector);
        registry.setPaused(poolId, paused);
    }

    function setGlobalPaused(bool paused) external onlyPrimary {
        if (locked && !paused) revert Locked();
        emit PrimaryCall(this.setGlobalPaused.selector);
        registry.setGlobalPaused(paused);
    }

    // ─── Recovery: stop everything now; change keys after the delay ─────

    /// @notice Stop every pool at once and lock the primary out of
    ///         unpausing and of setting the keeper.
    function emergencyPause() external onlyRecovery {
        locked = true;
        emit EmergencyPaused(msg.sender);
        registry.setGlobalPaused(true);
    }

    /// @notice Lift the lock. It unpauses nothing: the primary decides that.
    function releaseLock() external onlyRecovery {
        locked = false;
        emit LockReleased(msg.sender);
    }

    /// @notice Start replacing the primary, or handing the operator seat to
    ///         `target` (a migration). Completes after `delay`.
    function initiate(Kind kind, address target) external onlyRecovery {
        if (kind == Kind.None || target == address(0) || target == recovery || target == primary) {
            revert ZeroAddress();
        }
        if (pending.kind != Kind.None) revert AlreadyPending();
        uint64 readyAt = uint64(block.timestamp) + delay;
        pending = Pending(kind, target, readyAt);
        emit ChangeInitiated(kind, target, readyAt);
    }

    /// @notice Cancel the pending change: the recovery key at any time, the
    ///         primary only while not locked.
    function cancel() external {
        if (msg.sender != recovery) {
            if (msg.sender != primary) revert NotPrimary();
            if (locked) revert Locked();
        }
        Pending memory p = pending;
        if (p.kind == Kind.None) revert NothingPending();
        delete pending;
        emit ChangeCancelled(p.kind, p.target, msg.sender);
    }

    /// @notice Complete a pending change once its delay has passed. Anyone.
    function complete() external {
        Pending memory p = pending;
        if (p.kind == Kind.None) revert NothingPending();
        if (block.timestamp < p.readyAt) revert NotReady();
        delete pending;
        emit ChangeCompleted(p.kind, p.target);
        if (p.kind == Kind.ReplacePrimary) {
            primary = p.target;
        } else if (p.kind == Kind.SetKeeper) {
            registry.setKeeper(p.target);
        } else if (p.kind == Kind.RotateRecovery) {
            emit RecoveryKeyRotated(recovery, p.target);
            recovery = p.target;
        } else {
            registry.proposeOperator(p.target);
        }
    }
}
