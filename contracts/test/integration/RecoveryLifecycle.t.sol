// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

// Review F-8 + F-17 — the market stack as it would be redeployed (registry
// with one-way finality, router v3 that follows the recovery primary, the
// operator seat held by OperatorRecovery), run through a whole game and a
// recovery: the primary credential is lost while a seeded game is live, the
// recovery key stops everything, waits the 72-hour delay, installs a new
// primary, and the new primary reclaims the seed, redeems, and seeds again.

import {Test} from "forge-std/Test.sol";
import {MockERC20} from "solmate/test/utils/mocks/MockERC20.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {Market} from "../../src/markets/Market.sol";
import {MarketFactory} from "../../src/markets/MarketFactory.sol";
import {MarketPoolBootstrap} from "../../src/markets/MarketPoolBootstrap.sol";
import {Resolver} from "../../src/markets/Resolver.sol";
import {SeederLiquidityRouter, IOperatorRecoveryPrimary} from "../../src/markets/SeederLiquidityRouter.sol";
import {DynamicMarketHook} from "../../src/hooks/dynamic-market/DynamicMarketHook.sol";
import {MarketStateRegistry} from "../../src/hooks/dynamic-market/MarketStateRegistry.sol";
import {MarketErrors} from "../../src/hooks/dynamic-market/MarketErrors.sol";
import {OperatorRecovery} from "../../src/hooks/dynamic-market/OperatorRecovery.sol";
import {IMarketStateRegistry as I} from "../../src/hooks/dynamic-market/IMarketStateRegistry.sol";

contract RecoveryLifecycleTest is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint160 constant BITS = uint160(0x28C0);
    uint160 constant SQRT_HALF_X96 = 56_022_770_974_786_139_918_731_938_228;
    uint160 constant SQRT_TWO_X96 = 112_045_541_949_572_279_837_463_876_454;
    uint128 constant SEED = 1e9;
    int24 constant LO = -6000;
    int24 constant HI = 6000;
    uint64 constant DELAY = 72 hours;

    address deployer = makeAddr("deployer");
    address seeder = makeAddr("seeder"); // primary (Circle seeder wallet)
    address offline = makeAddr("offline"); // recovery key
    address newSeeder = makeAddr("newSeeder");
    address keeper = makeAddr("keeper");
    address signer = makeAddr("resolverSigner");
    address resolverOwner = makeAddr("resolverOwner");
    address trader = makeAddr("trader");
    address stranger = makeAddr("stranger");

    MockERC20 usdc;
    PoolManager manager;
    MarketStateRegistry registry;
    OperatorRecovery rec;
    SeederLiquidityRouter router;
    DynamicMarketHook hook;
    MarketFactory factory;
    Resolver resolver;
    PoolSwapTest swapRouter;

    function setUp() public {
        vm.warp(1_000_000);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        manager = new PoolManager(address(this));
        swapRouter = new PoolSwapTest(manager);

        // The deployment order in DeployMarketStackV3.s.sol.
        vm.startPrank(deployer);
        registry = new MarketStateRegistry(deployer, keeper);
        rec = new OperatorRecovery(registry, seeder, offline, DELAY);
        registry.proposeOperator(address(rec));
        rec.acceptOperatorSeat();
        router = new SeederLiquidityRouter(manager, I(address(registry)), IOperatorRecoveryPrimary(address(rec)));
        vm.stopPrank();

        address target = address(uint160(0x33330000 | uint160(BITS)));
        deployCodeTo(
            "DynamicMarketHook.sol:DynamicMarketHook",
            abi.encode(IPoolManager(address(manager)), I(address(registry))),
            target
        );
        hook = DynamicMarketHook(target);

        resolver = new Resolver(resolverOwner, signer);
        factory = new MarketFactory(usdc, address(resolver));
        vm.prank(resolverOwner);
        resolver.setFactory(factory);
    }

    struct Game {
        bytes32 id;
        Market market;
        MockERC20 yes;
        PoolKey key;
        uint160 fair;
        uint64 kickoff;
    }

    function _game(string memory name, address registrant) internal returns (Game memory g) {
        g.id = keccak256(bytes(name));
        g.kickoff = uint64(block.timestamp + 1 days);
        g.market = factory.createMarket(g.id, g.kickoff, name);
        g.yes = MockERC20(address(g.market.yesToken()));
        bool yesIsToken0;
        (g.key, yesIsToken0) = MarketPoolBootstrap.poolKeyFor(
            g.market, address(usdc), LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, address(hook)
        );
        g.fair = yesIsToken0 ? SQRT_HALF_X96 : SQRT_TWO_X96;
        vm.prank(registrant);
        rec.registerPool(g.key.toId(), g.kickoff, g.kickoff + 4 hours, yesIsToken0, 6, false);
    }

    function _fund(address who, Game memory g, uint256 amount) internal {
        usdc.mint(who, amount * 2);
        vm.startPrank(who);
        usdc.approve(address(g.market), type(uint256).max);
        g.market.split(amount);
        g.yes.approve(address(router), type(uint256).max);
        usdc.approve(address(router), type(uint256).max);
        vm.stopPrank();
    }

    function _p(int256 delta) internal pure returns (ModifyLiquidityParams memory) {
        return ModifyLiquidityParams({tickLower: LO, tickUpper: HI, liquidityDelta: delta, salt: 0});
    }

    function _guard(Game memory g) internal pure returns (SeederLiquidityRouter.PriceGuard memory) {
        int24 t = TickMath.getTickAtSqrtPrice(g.fair);
        return SeederLiquidityRouter.PriceGuard({
            target: g.fair, min: TickMath.getSqrtPriceAtTick(t - 200), max: TickMath.getSqrtPriceAtTick(t + 200)
        });
    }

    function _liquidity(Game memory g) internal view returns (uint128 l) {
        (l,,) = IPoolManager(address(manager)).getPositionInfo(g.key.toId(), address(router), LO, HI, 0);
    }

    function _buyYes(Game memory g, uint256 usdcIn) internal {
        _buy(g, usdcIn, false);
    }

    /// A buy that must be refused (finished or paused market).
    function _buyRefused(Game memory g, uint256 usdcIn) internal {
        _buy(g, usdcIn, true);
    }

    function _buy(Game memory g, uint256 usdcIn, bool refused) internal {
        usdc.mint(trader, usdcIn);
        vm.startPrank(trader);
        usdc.approve(address(swapRouter), type(uint256).max);
        if (refused) vm.expectRevert();
        bool zeroForOne = Currency.unwrap(g.key.currency0) == address(usdc);
        swapRouter.swap(
            g.key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(usdcIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopPrank();
    }

    function _keeper(Game memory g, I.EventState st) internal {
        vm.prank(keeper);
        registry.updateMarket(g.key.toId(), 6_000, 8_000, st);
    }

    /// The deployed shape: the recovery contract holds the seat, the router
    /// answers to its primary, and the deployer keeps nothing.
    function test_wiring() public view {
        assertEq(registry.operator(), address(rec));
        assertEq(router.seeder(), seeder);
        assertEq(address(router.recovery()), address(rec));
        assertEq(rec.delay(), DELAY);
        assertEq(registry.pendingOperator(), address(0));
    }

    function test_fullGameAndRecoveryFromALostPrimary() public {
        // ── Seeding by the primary, through the recovery contract ─────────
        Game memory g = _game("Home vs Away", seeder);
        _fund(seeder, g, 5_000e6);
        vm.prank(seeder);
        router.modifyLiquidity(g.key, _p(int256(uint256(SEED))), "", _guard(g));
        assertEq(_liquidity(g), SEED);

        // Nobody else can touch the seed: not a stranger, not the offline
        // key, not the deployer, not the keeper.
        address[4] memory others = [stranger, offline, deployer, keeper];
        for (uint256 i = 0; i < others.length; i++) {
            vm.prank(others[i]);
            vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
            router.modifyLiquidity(g.key, _p(-1), "", _guard(g));
        }

        // ── The game: a trader buys, the game ends ───────────────────────
        vm.warp(g.kickoff + 1 hours);
        _keeper(g, I.EventState.LIVE);
        _buyYes(g, 50e6);
        uint256 traderYes = g.yes.balanceOf(trader);
        assertGt(traderYes, 0);
        vm.warp(g.kickoff + 3 hours);
        _keeper(g, I.EventState.FINAL);

        // F-8: the keeper key cannot reopen it, and nothing trades.
        vm.prank(keeper);
        vm.expectRevert(
            abi.encodeWithSelector(
                MarketErrors.TerminalState.selector, uint8(I.EventState.FINAL), uint8(I.EventState.LIVE)
            )
        );
        registry.updateMarket(g.key.toId(), 6_000, 8_000, I.EventState.LIVE);
        _buyRefused(g, 1e6);

        // ── The primary credential is lost ───────────────────────────────
        vm.startPrank(offline);
        rec.emergencyPause();
        rec.initiate(OperatorRecovery.Kind.ReplacePrimary, newSeeder);
        vm.stopPrank();
        assertTrue(registry.globalPaused());

        // Whoever holds the lost key cannot stop the recovery, unpause, or
        // drain the seed during the delay (re-check D-1).
        vm.startPrank(seeder);
        vm.expectRevert(OperatorRecovery.Locked.selector);
        rec.cancel();
        vm.expectRevert(OperatorRecovery.Locked.selector);
        rec.setGlobalPaused(false);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(g.key, _p(-int256(uint256(SEED))), "", _guard(g));
        vm.stopPrank();
        assertEq(router.seeder(), address(0), "nobody controls the seed while locked");
        assertEq(_liquidity(g), SEED);

        // Settlement does not wait for recovery: the Resolver is separate.
        vm.startPrank(signer);
        resolver.freeze(g.id);
        resolver.resolve(g.id, 0); // home (YES) won
        vm.stopPrank();
        _keeper(g, I.EventState.RESOLVED);

        // Holders are paid during the recovery delay.
        uint256 before = usdc.balanceOf(trader);
        vm.prank(trader);
        g.market.redeem();
        assertEq(usdc.balanceOf(trader) - before, traderYes, "winners redeem 1:1 while recovery waits");

        // The 72-hour delay is enforced to the second.
        vm.warp(block.timestamp + DELAY - 1);
        vm.expectRevert(OperatorRecovery.NotReady.selector);
        rec.complete();
        vm.warp(block.timestamp + 1);
        rec.complete();
        assertEq(rec.primary(), newSeeder);
        // Still locked: even the new primary waits for the owner's release.
        assertEq(router.seeder(), address(0));
        vm.prank(newSeeder);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(g.key, _p(-int256(uint256(SEED))), "", _guard(g));
        vm.prank(offline);
        rec.releaseLock();
        assertEq(router.seeder(), newSeeder);

        // ── The new primary reclaims the seed; the old key cannot ────────
        vm.prank(seeder);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(g.key, _p(-int256(uint256(SEED))), "", _guard(g));

        uint256 usdcBefore = usdc.balanceOf(newSeeder);
        uint256 yesBefore = g.yes.balanceOf(newSeeder);
        vm.prank(newSeeder);
        router.modifyLiquidity(g.key, _p(-int256(uint256(SEED))), "", _guard(g));
        assertEq(_liquidity(g), 0);
        assertGt(usdc.balanceOf(newSeeder), usdcBefore, "the seed's USDC goes to the new primary");
        uint256 reclaimedYes = g.yes.balanceOf(newSeeder) - yesBefore;
        assertGt(reclaimedYes, 0);
        assertEq(usdc.balanceOf(address(router)), 0);
        assertEq(g.yes.balanceOf(address(router)), 0);

        // The reclaimed winning tokens redeem.
        before = usdc.balanceOf(newSeeder);
        vm.prank(newSeeder);
        g.market.redeem();
        assertEq(usdc.balanceOf(newSeeder) - before, reclaimedYes);

        // ── Normal operation resumes under the new primary ───────────────
        vm.prank(newSeeder);
        rec.setGlobalPaused(false);
        Game memory g2 = _game("Next vs Game", newSeeder);
        _fund(newSeeder, g2, 5_000e6);
        vm.prank(newSeeder);
        router.modifyLiquidity(g2.key, _p(int256(uint256(SEED))), "", _guard(g2));
        assertEq(_liquidity(g2), SEED);
        vm.warp(g2.kickoff + 1 hours);
        _keeper(g2, I.EventState.LIVE);
        _buyYes(g2, 10e6);

        // The finished game stays finished even after the global unpause.
        _buyRefused(g, 1e6);
    }

    /// A voided game: absorbing on chain, and holders and the seeder are
    /// paid at cost.
    function test_voidedGameIsFinalAndPaysAtCost() public {
        Game memory g = _game("Postponed", seeder);
        _fund(seeder, g, 5_000e6);
        vm.prank(seeder);
        router.modifyLiquidity(g.key, _p(int256(uint256(SEED))), "", _guard(g));
        vm.warp(g.kickoff + 1 hours);
        _keeper(g, I.EventState.LIVE);
        _buyYes(g, 20e6);
        _keeper(g, I.EventState.VOID);
        vm.prank(keeper);
        vm.expectRevert();
        registry.updateMarket(g.key.toId(), 6_000, 8_000, I.EventState.LIVE);

        vm.prank(signer);
        resolver.voidMarket(g.id);
        vm.prank(seeder);
        router.modifyLiquidity(g.key, _p(-int256(uint256(SEED))), "", _guard(g));
        uint256 before = usdc.balanceOf(trader);
        vm.prank(trader);
        g.market.redeemInvalid();
        assertGt(usdc.balanceOf(trader), before);
    }

    /// The seat can still move on to a future stack, only via the recovery
    /// key and the delay; the router then follows the new operator directly.
    function test_seatHandOverAfterTheDelay() public {
        address nextOperator = makeAddr("nextOperator");
        vm.prank(offline);
        rec.initiate(OperatorRecovery.Kind.HandOverSeat, nextOperator);
        vm.warp(block.timestamp + DELAY);
        rec.complete();
        vm.prank(nextOperator);
        registry.acceptOperator();
        assertEq(registry.operator(), nextOperator);
        assertEq(router.seeder(), nextOperator);
    }

    /// Re-check D-1, as the reviewer wrote the attack: a stolen primary
    /// tries to pull the seed after the owner has locked.
    function test_D1_aStolenPrimaryCannotDrainDuringTheLock() public {
        Game memory g = _game("Stolen", seeder);
        _fund(seeder, g, 5_000e6);
        vm.prank(seeder);
        router.modifyLiquidity(g.key, _p(int256(uint256(SEED))), "", _guard(g));
        vm.startPrank(offline);
        rec.emergencyPause();
        rec.initiate(OperatorRecovery.Kind.ReplacePrimary, newSeeder);
        vm.stopPrank();
        vm.prank(seeder);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(g.key, _p(-int256(uint256(SEED))), "", _guard(g));
        assertEq(_liquidity(g), SEED);
    }

    /// Re-check D-2: a stolen primary cannot install a hostile keeper whose
    /// terminal writes would be permanent.
    function test_D2_aStolenPrimaryCannotSetTheKeeper() public {
        (bool ok,) = address(rec).call(abi.encodeWithSignature("setKeeper(address)", stranger));
        assertFalse(ok);
        vm.prank(seeder);
        vm.expectRevert(OperatorRecovery.NotRecovery.selector);
        rec.initiate(OperatorRecovery.Kind.SetKeeper, stranger);
        assertEq(registry.keeper(), keeper);
    }
}
