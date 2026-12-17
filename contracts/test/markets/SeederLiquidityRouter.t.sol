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
import {SeederLiquidityRouter} from "../../src/markets/SeederLiquidityRouter.sol";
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

    function setUp() public {
        vm.warp(1_000_000);
        kickoff = uint64(block.timestamp + 1 days);
        usdc = new MockERC20("USD Coin", "USDC", 6);
        manager = new PoolManager(address(this));
        registry = new MarketStateRegistry(operator, keeper);
        swapRouter = new PoolSwapTest(manager);
        testRouter = new PoolModifyLiquidityTest(manager);
        router = new SeederLiquidityRouter(manager, I(address(registry)));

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
        manager.initialize(key, yesIsToken0 ? SQRT_HALF_X96 : SQRT_TWO_X96);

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
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "");
        assertEq(_routerLiquidity(), SEED);
        assertLt(usdc.balanceOf(operator) + yes.balanceOf(operator), usdcBefore + yesBefore, "seed paid in");

        vm.prank(operator);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "");
        assertEq(_routerLiquidity(), 0);
        // Back to the operator, less at most a unit of rounding per token.
        assertApproxEqAbs(usdc.balanceOf(operator), usdcBefore, 1);
        assertApproxEqAbs(yes.balanceOf(operator), yesBefore, 1);
        _assertRouterEmpty();
    }

    function test_strangerCannotRemoveTheSeed() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "");
        vm.prank(stranger);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "");
        assertEq(_routerLiquidity(), SEED);
        assertEq(usdc.balanceOf(stranger) + yes.balanceOf(stranger), 0);
    }

    function test_strangerCannotAdd() public {
        _fund(stranger, 1_000e6);
        vm.prank(stranger);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "");
    }

    function test_keeperCannotTouchPositions() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "");
        vm.prank(keeper);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "");
    }

    function test_unlockCallbackOnlyFromTheManager() public {
        vm.prank(stranger);
        vm.expectRevert(SeederLiquidityRouter.NotPoolManager.selector);
        router.unlockCallback(abi.encode(SeederLiquidityRouter.CallbackData(stranger, key, _params(-1), "")));
    }

    function test_nativeCurrencyRejected() public {
        PoolKey memory native = key;
        native.currency0 = Currency.wrap(address(0));
        vm.prank(operator);
        vm.expectRevert(SeederLiquidityRouter.NativeCurrencyUnsupported.selector);
        router.modifyLiquidity(native, _params(int256(uint256(SEED))), "");
    }

    /// The operator role moves with the registry's handover; the old
    /// operator loses the positions the moment the new one accepts.
    function test_handoverMovesControl() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "");

        vm.prank(operator);
        registry.proposeOperator(nextOperator);
        // Proposed, not accepted: the old operator still controls.
        vm.prank(nextOperator);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-1), "");

        vm.prank(nextOperator);
        registry.acceptOperator();

        vm.prank(operator);
        vm.expectRevert(SeederLiquidityRouter.NotOperator.selector);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "");

        uint256 before = usdc.balanceOf(nextOperator) + yes.balanceOf(nextOperator);
        vm.prank(nextOperator);
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "");
        assertGt(usdc.balanceOf(nextOperator) + yes.balanceOf(nextOperator), before);
        assertEq(_routerLiquidity(), 0);
    }

    /// Trading fees earned by the seed go to the operator on exit, and the
    /// exit works after the final whistle (the hook halts adds and swaps,
    /// never removals).
    function test_feesAndExitAfterFinal() public {
        vm.prank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(SEED))), "");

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
        router.modifyLiquidity(key, _params(-int256(uint256(SEED))), "");
        assertGt(usdc.balanceOf(operator), usdcBefore, "exit pays out after FINAL");
        assertEq(_routerLiquidity(), 0);
        _assertRouterEmpty();
    }

    /// Any seed size round-trips, and the router never keeps a token.
    function testFuzz_roundTrip(uint128 liquidity) public {
        liquidity = uint128(bound(liquidity, 1e3, 5e9));
        vm.startPrank(operator);
        router.modifyLiquidity(key, _params(int256(uint256(liquidity))), "");
        router.modifyLiquidity(key, _params(-int256(uint256(liquidity))), "");
        vm.stopPrank();
        assertEq(_routerLiquidity(), 0);
        _assertRouterEmpty();
    }

    function _assertRouterEmpty() internal view {
        assertEq(usdc.balanceOf(address(router)), 0, "router holds no USDC");
        assertEq(yes.balanceOf(address(router)), 0, "router holds no YES");
    }
}
