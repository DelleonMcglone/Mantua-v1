// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {MockERC20} from "solmate/test/utils/mocks/MockERC20.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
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
import {IMarketStateRegistry as I} from "../../src/hooks/dynamic-market/IMarketStateRegistry.sol";

/// R-1 — the seed liquidity must be withdrawable only by the seeder.
///
/// The first test proves the finding on v4's PoolModifyLiquidityTest (what
/// the server used): a stranger withdraws the operator's seed and keeps the
/// tokens. The rest prove SeederLiquidityRouter closes it, keeps the
/// operator's normal add/remove (including during the final halt), follows
/// an operator handover, and leaves nothing behind in the router.
contract SeederLiquidityRouterTest is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint160 constant EXPECTED_BITS = uint160(0x28C0);
    uint160 constant SQRT_HALF_X96 = 56_022_770_974_786_139_918_731_938_228;
    uint160 constant SQRT_TWO_X96 = 112_045_541_949_572_279_837_463_876_454;
    uint128 constant SEED = 1e9;
    int24 constant LO = -6000;
    int24 constant HI = 6000;

    address operator = makeAddr("operator");
    address keeper = makeAddr("keeper");
    address stranger = makeAddr("stranger");
    address nextOperator = makeAddr("nextOperator");

    MockERC20 usdc;
    PoolManager manager;
    MarketStateRegistry registry;
    DynamicMarketHook hook;
    MarketFactory factory;
    Market market;
    MockERC20 yes;
    PoolSwapTest swapRouter;
    PoolModifyLiquidityTest testRouter;
    SeederLiquidityRouter router;
    PoolKey key;
    uint64 kickoff;
    uint160 fair;

    function setUp() public {
        vm.warp(1_000_000);
        kickoff = uint64(block.timestamp + 1 days);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        manager = new PoolManager(address(this));
        registry = new MarketStateRegistry(operator, keeper);
        swapRouter = new PoolSwapTest(manager);
        testRouter = new PoolModifyLiquidityTest(manager);
        router = new SeederLiquidityRouter(manager, I(address(registry)), IOperatorRecoveryPrimary(address(0)));

        address target = address(uint160(0x22220000 | uint160(EXPECTED_BITS)));
        deployCodeTo(
            "DynamicMarketHook.sol:DynamicMarketHook",
            abi.encode(IPoolManager(address(manager)), I(address(registry))),
            target
        );
        hook = DynamicMarketHook(target);

        Resolver resolver = new Resolver(operator, keeper);
        factory = new MarketFactory(usdc, address(resolver));
        vm.prank(operator);
        resolver.setFactory(factory);
        market = factory.createMarket(keccak256("router:market"), kickoff, "Home to beat Away");
        yes = MockERC20(address(market.yesToken()));

        bool yesIsToken0;
        (key, yesIsToken0) =
            MarketPoolBootstrap.poolKeyFor(market, address(usdc), LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, address(hook));
        vm.prank(operator);
        registry.registerPool(key.toId(), kickoff, kickoff + 4 hours, yesIsToken0, 6, true);
        fair = yesIsToken0 ? SQRT_HALF_X96 : SQRT_TWO_X96;
        manager.initialize(key, fair);

        // The operator (the seeder) holds YES + USDC to seed with.
        _fund(operator, 5_000e6);
        _fund(nextOperator, 5_000e6);
    }

    function _fund(address who, uint256 amount) internal {
        usdc.mint(who, amount * 2);
        vm.startPrank(who);
        usdc.approve(address(market), type(uint256).max);
        market.split(amount);
        yes.approve(address(router), type(uint256).max);
        usdc.approve(address(router), type(uint256).max);
        yes.approve(address(testRouter), type(uint256).max);
        usdc.approve(address(testRouter), type(uint256).max);
        vm.stopPrank();
    }

    function _params(int256 delta) internal pure returns (ModifyLiquidityParams memory) {
        return ModifyLiquidityParams({tickLower: LO, tickUpper: HI, liquidityDelta: delta, salt: 0});
    }

    /// The seeder's guard: land at the fair price, within ±200 ticks (~2%).
    function _guard() internal view returns (SeederLiquidityRouter.PriceGuard memory) {
        int24 t = TickMath.getTickAtSqrtPrice(fair);
        return SeederLiquidityRouter.PriceGuard({
            target: fair, min: TickMath.getSqrtPriceAtTick(t - 200), max: TickMath.getSqrtPriceAtTick(t + 200)
        });
    }

    function _routerLiquidity() internal view returns (uint128 l) {
        (l,,) = IPoolManager(address(manager)).getPositionInfo(key.toId(), address(router), LO, HI, 0);
    }

    // ─── The finding ─────────────────────────────────────────────────────

    /// R-1 as found: on v4's test router the position belongs to the router,
    /// so a stranger can remove the operator's seed and is paid for it.
    function test_R1_testRouterLetsAStrangerTakeTheSeed() public {
        vm.prank(operator);
        testRouter.modifyLiquidity(key, _params(int256(uint256(SEED))), "");
        assertEq(usdc.balanceOf(stranger), 0);
        assertEq(yes.balanceOf(stranger), 0);

        vm.prank(stranger);
        testRouter.modifyLiquidity(key, _params(-int256(uint256(SEED))), "");

        assertGt(usdc.balanceOf(stranger) + yes.balanceOf(stranger), 0, "the stranger was paid the seed");
    }

    // ─── The fix ─────────────────────────────────────────────────────────

    function test_operatorSeedsAndWithdraws() public {
        uint256 usdcBefore = usdc.balanceOf(operator);
        uint256 yesBefore = yes.balanceOf(operator);
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());
        assertEq(_routerLiquidity(), SEED);
        assertLt(usdc.balanceOf(operator) + yes.balanceOf(operator), usdcBefore + yesBefore, "seed paid in");

        vm.prank(operator);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "", _guard());
        assertEq(_routerLiquidity(), 0);
        // Back to the operator, less at most a unit of rounding per token.
        assertApproxEqAbs(usdc.balanceOf(operator), usdcBefore, 1);
        assertApproxEqAbs(yes.balanceOf(operator), yesBefore, 1);
        _assertRouterEmpty();
    }

    function test_strangerCannotRemoveTheSeed() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());
        vm.prank(stranger);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "", _guard());
        assertEq(_routerLiquidity(), SEED);
        assertEq(usdc.balanceOf(stranger) + yes.balanceOf(stranger), 0);
    }

    function test_strangerCannotAdd() public {
        _fund(stranger, 1_000e6);
        vm.prank(stranger);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());
    }

    function test_keeperCannotTouchPositions() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());
        vm.prank(keeper);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "", _guard());
    }

    function test_unlockCallbackOnlyFromTheManager() public {
        vm.prank(stranger);
        vm.expectRevert(SeederLiquidityRouter.NotPoolManager.selector);
        router.unlockCallback(abi.encode(SeederLiquidityRouter.CallbackData(stranger, key, _params(-1), "", _guard())));
    }

    function test_nativeCurrencyRejected() public {
        PoolKey memory native = key;
        native.currency0 = Currency.wrap(address(0));
        vm.prank(operator);
        vm.expectRevert(SeederLiquidityRouter.NativeCurrencyUnsupported.selector);
        router.modifyLiquidity(native, _params(int256(uint256(SEED))), "", _guard());
    }

    /// The operator role moves with the registry's handover; the old
    /// operator loses the positions the moment the new one accepts.
    function test_handoverMovesControl() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());

        vm.prank(operator);
        registry.proposeOperator(nextOperator);
        // Proposed, not accepted: the old operator still controls.
        vm.prank(nextOperator);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-1), "", _guard());

        vm.prank(nextOperator);
        registry.acceptOperator();

        vm.prank(operator);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "", _guard());

        uint256 before = usdc.balanceOf(nextOperator) + yes.balanceOf(nextOperator);
        vm.prank(nextOperator);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "", _guard());
        assertGt(usdc.balanceOf(nextOperator) + yes.balanceOf(nextOperator), before);
        assertEq(_routerLiquidity(), 0);
    }

    /// Trading fees earned by the seed go to the operator on exit, and the
    /// exit works after the final whistle (the hook halts adds and swaps,
    /// never removals).
    function test_feesAndExitAfterFinal() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());

        // A trader buys YES with USDC through the public swap router.
        address trader = makeAddr("trader");
        usdc.mint(trader, 1_000e6);
        vm.startPrank(trader);
        usdc.approve(address(swapRouter), type(uint256).max);
        bool zeroForOne = Currency.unwrap(key.currency0) == address(usdc);
        swapRouter.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(50e6),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopPrank();

        vm.warp(kickoff + 3 hours);
        vm.prank(keeper);
        registry.updateMarket(key.toId(), 10_000, 10_000, I.EventState.FINAL);

        uint256 usdcBefore = usdc.balanceOf(operator);
        vm.prank(operator);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "", _guard());
        assertGt(usdc.balanceOf(operator), usdcBefore, "exit pays out after FINAL");
        assertEq(_routerLiquidity(), 0);
        _assertRouterEmpty();
    }

    /// Any seed size round-trips, and the router never keeps a token.
    function testFuzz_roundTrip(uint128 liquidity) public {
        liquidity = uint128(bound(liquidity, 1e3, 5e9));
        vm.startPrank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(liquidity))), "", _guard());
        router.modifyLiquidity(key, _params(-int256(uint256(liquidity))), "", _guard());
        vm.stopPrank();
        assertEq(_routerLiquidity(), 0);
        _assertRouterEmpty();
    }

    function _assertRouterEmpty() internal view {
        assertEq(usdc.balanceOf(address(router)), 0, "router holds no USDC");
        assertEq(yes.balanceOf(address(router)), 0, "router holds no YES");
    }

    // ─── Review F-1: the seed lands only at the operator's price ─────────

    function _sqrt(PoolKey memory k) internal view returns (uint160 p) {
        (p,,,) = StateLibrary.getSlot0(IPoolManager(address(manager)), k.toId());
    }

    function _attacker() internal returns (address a) {
        a = makeAddr("attacker");
        usdc.mint(a, 2_000e6);
        vm.startPrank(a);
        usdc.approve(address(market), type(uint256).max);
        market.split(500e6);
        usdc.approve(address(swapRouter), type(uint256).max);
        yes.approve(address(swapRouter), type(uint256).max);
        yes.approve(address(testRouter), type(uint256).max);
        usdc.approve(address(testRouter), type(uint256).max);
        vm.stopPrank();
    }

    function _swap(address who, PoolKey memory k, bool buyYes, int256 amountIn, uint160 limit) internal {
        bool usdcIs0 = Currency.unwrap(k.currency0) == address(usdc);
        vm.prank(who);
        swapRouter.swap(
            k,
            SwapParams({zeroForOne: buyYes ? usdcIs0 : !usdcIs0, amountSpecified: -amountIn, sqrtPriceLimitX96: limit}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    /// YES at ~0.95 USDC (tick ±513 from the 0.5 fair price's side).
    function _skewed() internal view returns (uint160) {
        bool yesIs0 = Currency.unwrap(key.currency0) == address(yes);
        return TickMath.getSqrtPriceAtTick(yesIs0 ? int24(-513) : int24(513));
    }

    function _value(address a) internal view returns (int256) {
        return int256(usdc.balanceOf(a)) + int256(yes.balanceOf(a)) / 2; // YES at fair 0.5
    }

    function _sellBackToFair(address a) internal {
        for (uint256 k; k < 40 && _sqrt(key) != fair; ++k) _swap(a, key, false, 80e6, fair);
    }

    /// The reviewers' attack: push the empty pool's price for free, wait for
    /// the seed, sell back. v2 re-centres the empty pool inside the add.
    function test_F1_emptyPoolPushIsUndoneBeforeTheSeed() public {
        address a = _attacker();
        int256 v0 = _value(a);
        _swap(a, key, true, 1, _skewed());
        assertEq(_sqrt(key), _skewed(), "attacker moved the empty pool");

        vm.prank(operator);
        router.modifyLiquidity(
            key, ModifyLiquidityParams({tickLower: -887220, tickUpper: 887220, liquidityDelta: 45e6, salt: 0}), "", _guard()
        );
        assertEq(_sqrt(key), fair, "the seed landed at the operator's price");

        _sellBackToFair(a);
        assertLe(_value(a), v0, "no profit for the attacker");
        _assertRouterEmpty();
    }

    /// Front-run: the attacker initializes a registered pool at a bad price
    /// before the server's own initialize. v2 re-centres it the same way.
    function test_F1_frontRunInitializeIsUndoneBeforeTheSeed() public {
        Market m2 = factory.createMarket(keccak256("router:market2"), kickoff, "Two");
        (PoolKey memory k2, bool y0) =
            MarketPoolBootstrap.poolKeyFor(m2, address(usdc), LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, address(hook));
        vm.prank(operator);
        registry.registerPool(k2.toId(), kickoff, kickoff + 4 hours, y0, 6, true);
        uint160 fair2 = y0 ? SQRT_HALF_X96 : SQRT_TWO_X96;
        uint160 bad = TickMath.getSqrtPriceAtTick(y0 ? int24(-513) : int24(513));

        vm.prank(makeAddr("attacker"));
        manager.initialize(k2, bad);

        MockERC20 y2 = MockERC20(address(m2.yesToken()));
        usdc.mint(operator, 200e6);
        vm.startPrank(operator);
        usdc.approve(address(m2), type(uint256).max);
        m2.split(100e6);
        y2.approve(address(router), type(uint256).max);
        int24 t = TickMath.getTickAtSqrtPrice(fair2);
        router.modifyLiquidity(
            k2,
            ModifyLiquidityParams({tickLower: -887220, tickUpper: 887220, liquidityDelta: 45e6, salt: 0}),
            "",
            SeederLiquidityRouter.PriceGuard({
                target: fair2, min: TickMath.getSqrtPriceAtTick(t - 200), max: TickMath.getSqrtPriceAtTick(t + 200)
            })
        );
        vm.stopPrank();
        assertEq(_sqrt(k2), fair2, "seeded at the operator's price, not the attacker's");
    }

    /// A router-initialized pool: the seed itself opens the pool.
    function test_F1_uninitializedPoolOpensAtTarget() public {
        Market m3 = factory.createMarket(keccak256("router:market3"), kickoff, "Three");
        (PoolKey memory k3, bool y0) =
            MarketPoolBootstrap.poolKeyFor(m3, address(usdc), LPFeeLibrary.DYNAMIC_FEE_FLAG, 60, address(hook));
        vm.prank(operator);
        registry.registerPool(k3.toId(), kickoff, kickoff + 4 hours, y0, 6, true);
        uint160 fair3 = y0 ? SQRT_HALF_X96 : SQRT_TWO_X96;
        MockERC20 y3 = MockERC20(address(m3.yesToken()));
        usdc.mint(operator, 200e6);
        vm.startPrank(operator);
        usdc.approve(address(m3), type(uint256).max);
        m3.split(100e6);
        y3.approve(address(router), type(uint256).max);
        router.modifyLiquidity(
            k3,
            ModifyLiquidityParams({tickLower: -887220, tickUpper: 887220, liquidityDelta: 45e6, salt: 0}),
            "",
            SeederLiquidityRouter.PriceGuard({target: fair3, min: fair3, max: fair3})
        );
        vm.stopPrank();
        assertEq(_sqrt(k3), fair3);
    }

    /// Someone else's liquidity holds the pool at a bad price: the add is
    /// refused (no loss; the seed waits).
    function test_F1_foreignLiquidityAtBadPriceRefusesTheAdd() public {
        address a = _attacker();
        _swap(a, key, true, 1, _skewed());
        vm.prank(a);
        testRouter.modifyLiquidity(key, _params(1e6), "");
        vm.prank(operator);
        vm.expectPartialRevert(SeederLiquidityRouter.PriceOutOfBounds.selector);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());
    }

    function test_F1_addWithoutAGuardIsRefused() public {
        vm.prank(operator);
        vm.expectRevert(SeederLiquidityRouter.BadPriceGuard.selector);
        router.modifyLiquidity(
            key,
            _params(int256(uint256(SEED))),
            "",
            SeederLiquidityRouter.PriceGuard({target: 0, min: 0, max: 0})
        );
    }

    /// Removal needs no guard: the seed can always come out.
    function test_F1_removalIgnoresTheGuard() public {
        vm.startPrank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "", _guard());
        router.modifyLiquidity(
            key, _params(-int256(uint256(SEED))), "", SeederLiquidityRouter.PriceGuard({target: 0, min: 0, max: 0})
        );
        vm.stopPrank();
        assertEq(_routerLiquidity(), 0);
    }
}
