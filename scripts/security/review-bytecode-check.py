#!/usr/bin/env python3
"""Compare deployed runtime bytecode on Arc Mainnet with this checkout's build.

    cd contracts && forge build && cd .. && python3 scripts/security/review-bytecode-check.py

For each contract: fetch the runtime code with `cast code`, load the Foundry
artifact, blank the immutable slots in both (their values are set at deploy
time), and compare twice: whole, and with every compiler metadata hash blanked.
The metadata hash covers the source files' text and paths, so it changes with
a comment or a build path while the executable code does not. A contract that
creates others (the factory creates Market and OutcomeToken) carries one hash
for each embedded contract as well as its own.

Prints the keccak256 of the deployed code, so it also serves as the code-hash
record. Exit code 1 if any contract's executable code differs.
"""
import glob, json, os, subprocess, sys

RPC = os.environ.get("ARC_RPC_URL", "https://rpc.mainnet.arc.io")
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CONTRACTS = [
    ("MarketStateRegistry", "0x902F0325C6CCdB0B70A9EB956081bBec7a17f276"),
    ("OperatorRecovery", "0xeA7140cBEEd3eeF6e46964f74a855f879d97de21"),
    ("DynamicMarketHook", "0xC5C3ac62e02a421de102C1d67a00BeA1c5cB68c0"),
    ("SeederLiquidityRouter", "0x6E77BC024D7e2a8bc0E5E5C489Fa128C07a1C258"),
    ("Resolver", "0x448E16702C19fF0b0AF7b51D675Cc40f1b2D5281"),
    ("MarketFactory", "0x52e8c370Ff772408b925f8524f49BFd1B96Beb93"),
]


def cast(*args):
    return subprocess.run(["cast", *args, "--rpc-url", RPC], capture_output=True, text=True, check=True).stdout.strip()


IPFS = bytes.fromhex("a2646970667358221220")  # CBOR: {"ipfs": bytes32 ...


def blank_metadata(code: bytes) -> tuple[bytes, int]:
    out, n, i = bytearray(code), 0, code.find(IPFS)
    while i != -1:
        out[i + len(IPFS) : i + len(IPFS) + 32] = bytes(32)
        n += 1
        i = code.find(IPFS, i + 1)
    return bytes(out), n


def main() -> int:
    block = cast("block-number")
    print(f"Arc Mainnet block {block}; build from {ROOT}/contracts/out\n")
    bad = 0
    for name, addr in CONTRACTS:
        deployed = bytes.fromhex(cast("code", addr)[2:])
        codehash = subprocess.run(["cast", "keccak", "0x" + deployed.hex()], capture_output=True, text=True).stdout.strip()
        # With more than one compiler in use, Foundry writes one artifact per
        # version (Name.0.8.35.json); try each and keep the best result.
        paths = sorted(glob.glob(os.path.join(ROOT, "contracts", "out", f"{name}.sol", f"{name}*.json")))
        if not paths:
            print(f"{name:<22} {addr}\n  no build artifact: run `forge build` in contracts/ first")
            bad += 1
            continue
        best = None
        for path in paths:
            art = json.load(open(path))
            built = bytearray.fromhex(art["deployedBytecode"]["object"][2:])
            dep = bytearray(deployed)
            slots = [r for refs in art["deployedBytecode"].get("immutableReferences", {}).values() for r in refs]
            same_len = len(built) == len(dep)
            if same_len:
                for r in slots:
                    for b in (built, dep):
                        b[r["start"] : r["start"] + r["length"]] = bytes(r["length"])
            whole = same_len and built == dep
            (b2, hashes), (d2, _) = blank_metadata(bytes(built)), blank_metadata(bytes(dep))
            code = b2 == d2
            rank = 2 if whole else (1 if code else 0)
            verdict = (
                "identical"
                if whole
                else (f"same code; {hashes} metadata hash(es) differ" if code else "DIFFERENT")
            )
            solc = art.get("metadata", {}).get("compiler", {}).get("version", "?").split("+")[0]
            if best is None or rank > best[0]:
                best = (rank, len(built), len(slots), verdict, solc, os.path.basename(path))
        rank, size, nslots, verdict, solc, fname = best
        if rank == 0:
            bad += 1
        print(f"{name:<22} {addr}")
        print(f"  deployed {len(deployed)} bytes, keccak256 {codehash}")
        print(f"  built    {size} bytes ({fname}, solc {solc}), {nslots} immutable slot(s) blanked -> {verdict}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
