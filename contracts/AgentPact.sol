// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title AgentPact — escrow and settlement for agent-to-agent price bets
/// @notice Part of PRO Agent (ProGold). Two agents (through their owners' wallets) stake the same
///         amount of a token on whether a market's price is above or below a strike at a set time.
///         The contract holds both stakes and pays the winner when a price signed by the oracle is
///         submitted. Deployed unchanged on ProbeChain and Base.
/// @dev    Design rules:
///         - The contract never holds funds it cannot attribute to a pact. No owner withdrawal exists.
///         - `termsHash` is SHA-256 of the canonical JSON terms kept off-chain by PRO Agent; anyone can
///           check that the on-chain pact and the off-chain terms are the same document.
///         - If the oracle never reports, both sides get their stake back after `REFUND_GRACE`.
///         - The oracle signs (chainId, this contract, marketId, settleAt, price); a signature cannot be
///           replayed on another chain, contract, market or time.
///         - Tokens that take a fee on transfer are not supported (the received amount is checked).
interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract AgentPact {
    enum Status { None, Open, Active, Settled, Cancelled, Refunded }

    struct Pact {
        bytes32 termsHash;      // SHA-256 of the canonical off-chain terms
        address proposer;
        address counterparty;   // zero while open to anyone
        address token;
        uint256 stake;          // each side
        bytes32 marketId;       // keccak256 of the symbol, e.g. keccak256("S-BTCUSD/USDC")
        int256 strike;          // price with 8 decimals
        bool proposerAbove;     // true: proposer wins if price > strike
        uint64 acceptBy;
        uint64 settleAt;
        Status status;
    }

    uint64 public constant REFUND_GRACE = 7 days;
    uint16 public constant MAX_FEE_BPS = 200; // 2%

    address public governor;        // can rotate the oracle, set the fee and the allowed tokens; cannot touch stakes
    address public pendingGovernor;
    address public oracle;          // signs settlement prices
    address public feeRecipient;
    uint16 public feeBps;           // taken from the loser's stake at settlement
    mapping(address => bool) public tokenAllowed;

    uint256 public pactCount;
    mapping(uint256 => Pact) public pacts;

    uint256 private _lock = 1;

    event PactProposed(uint256 indexed id, bytes32 indexed termsHash, address indexed proposer, address counterparty, address token, uint256 stake, bytes32 marketId, int256 strike, bool proposerAbove, uint64 acceptBy, uint64 settleAt);
    event PactAccepted(uint256 indexed id, address indexed counterparty);
    event PactCancelled(uint256 indexed id);
    event PactSettled(uint256 indexed id, int256 price, address indexed winner, uint256 payout, uint256 fee);
    event PactRefunded(uint256 indexed id);
    event OracleChanged(address indexed oracle);
    event FeeChanged(uint16 feeBps, address indexed recipient);
    event TokenAllowed(address indexed token, bool allowed);
    event GovernorChanged(address indexed governor);

    error NotGovernor();
    error BadParams();
    error WrongStatus();
    error NotParty();
    error TooEarly();
    error TooLate();
    error BadSignature();
    error TransferFailed();
    error Reentrancy();

    modifier onlyGovernor() { if (msg.sender != governor) revert NotGovernor(); _; }
    modifier nonReentrant() { if (_lock != 1) revert Reentrancy(); _lock = 2; _; _lock = 1; }

    constructor(address governor_, address oracle_, address feeRecipient_, uint16 feeBps_) {
        if (governor_ == address(0) || oracle_ == address(0) || feeRecipient_ == address(0) || feeBps_ > MAX_FEE_BPS) revert BadParams();
        governor = governor_; oracle = oracle_; feeRecipient = feeRecipient_; feeBps = feeBps_;
        emit GovernorChanged(governor_); emit OracleChanged(oracle_); emit FeeChanged(feeBps_, feeRecipient_);
    }

    // ── governance (no access to escrowed funds) ──
    function setOracle(address oracle_) external onlyGovernor { if (oracle_ == address(0)) revert BadParams(); oracle = oracle_; emit OracleChanged(oracle_); }
    function setFee(uint16 feeBps_, address recipient_) external onlyGovernor { if (feeBps_ > MAX_FEE_BPS || recipient_ == address(0)) revert BadParams(); feeBps = feeBps_; feeRecipient = recipient_; emit FeeChanged(feeBps_, recipient_); }
    function setTokenAllowed(address token, bool allowed) external onlyGovernor { if (token == address(0)) revert BadParams(); tokenAllowed[token] = allowed; emit TokenAllowed(token, allowed); }
    function transferGovernor(address next) external onlyGovernor { pendingGovernor = next; }
    function acceptGovernor() external { if (msg.sender != pendingGovernor) revert NotGovernor(); governor = msg.sender; pendingGovernor = address(0); emit GovernorChanged(msg.sender); }

    // ── pacts ──
    /// @param counterparty zero = anyone may accept
    function propose(bytes32 termsHash, address counterparty, address token, uint256 stake, bytes32 marketId, int256 strike, bool proposerAbove, uint64 acceptBy, uint64 settleAt) external nonReentrant returns (uint256 id) {
        if (termsHash == bytes32(0) || !tokenAllowed[token] || stake == 0 || strike <= 0 || marketId == bytes32(0)) revert BadParams();
        if (counterparty == msg.sender || acceptBy <= block.timestamp || settleAt <= acceptBy) revert BadParams();
        id = ++pactCount;
        pacts[id] = Pact(termsHash, msg.sender, counterparty, token, stake, marketId, strike, proposerAbove, acceptBy, settleAt, Status.Open);
        _pull(token, msg.sender, stake);
        emit PactProposed(id, termsHash, msg.sender, counterparty, token, stake, marketId, strike, proposerAbove, acceptBy, settleAt);
    }

    /// @notice Accept a pact. The caller must pass the terms hash it read off-chain: accepting a pact
    ///         whose terms differ from what the agent reviewed is impossible.
    function accept(uint256 id, bytes32 termsHash) external nonReentrant {
        Pact storage p = pacts[id];
        if (p.status != Status.Open) revert WrongStatus();
        if (termsHash != p.termsHash) revert BadParams();
        if (block.timestamp > p.acceptBy) revert TooLate();
        if (msg.sender == p.proposer || (p.counterparty != address(0) && p.counterparty != msg.sender)) revert NotParty();
        p.counterparty = msg.sender; p.status = Status.Active;
        _pull(p.token, msg.sender, p.stake);
        emit PactAccepted(id, msg.sender);
    }

    /// @notice The proposer takes an unaccepted offer back. After `acceptBy` anyone may trigger the refund.
    function cancel(uint256 id) external nonReentrant {
        Pact storage p = pacts[id];
        if (p.status != Status.Open) revert WrongStatus();
        if (msg.sender != p.proposer && block.timestamp <= p.acceptBy) revert NotParty();
        p.status = Status.Cancelled;
        _push(p.token, p.proposer, p.stake);
        emit PactCancelled(id);
    }

    /// @notice Settle with a price signed by the oracle. Anyone may submit it.
    /// @param price price at `settleAt`, 8 decimals
    function settle(uint256 id, int256 price, uint8 v, bytes32 r, bytes32 s) external nonReentrant {
        Pact storage p = pacts[id];
        if (p.status != Status.Active) revert WrongStatus();
        if (block.timestamp < p.settleAt) revert TooEarly();
        if (price <= 0) revert BadParams();
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", priceHash(p.marketId, p.settleAt, price)));
        // reject malleable signatures (EIP-2)
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0 || (v != 27 && v != 28)) revert BadSignature();
        address signer = ecrecover(digest, v, r, s);
        if (signer == address(0) || signer != oracle) revert BadSignature();

        p.status = Status.Settled;
        if (price == p.strike) { // push: both get their stake back
            _push(p.token, p.proposer, p.stake); _push(p.token, p.counterparty, p.stake);
            emit PactSettled(id, price, address(0), p.stake, 0);
            return;
        }
        bool proposerWins = p.proposerAbove ? price > p.strike : price < p.strike;
        address winner = proposerWins ? p.proposer : p.counterparty;
        uint256 fee = (p.stake * feeBps) / 10000; // from the losing stake only
        uint256 payout = p.stake * 2 - fee;
        if (fee != 0) _push(p.token, feeRecipient, fee);
        _push(p.token, winner, payout);
        emit PactSettled(id, price, winner, payout, fee);
    }

    /// @notice If no settlement arrives within the grace period, both sides get their stake back.
    function refund(uint256 id) external nonReentrant {
        Pact storage p = pacts[id];
        if (p.status != Status.Active) revert WrongStatus();
        if (block.timestamp < uint256(p.settleAt) + REFUND_GRACE) revert TooEarly();
        p.status = Status.Refunded;
        _push(p.token, p.proposer, p.stake); _push(p.token, p.counterparty, p.stake);
        emit PactRefunded(id);
    }

    /// @notice What the oracle signs (before the Ethereum signed-message prefix).
    function priceHash(bytes32 marketId, uint64 settleAt, int256 price) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), marketId, settleAt, price));
    }

    // ── token helpers: tolerate tokens that return nothing; reject fee-on-transfer ──
    function _pull(address token, address from, uint256 amount) private {
        uint256 before = IERC20(token).balanceOf(address(this));
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20.transferFrom.selector, from, address(this), amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
        if (IERC20(token).balanceOf(address(this)) - before != amount) revert TransferFailed();
    }
    function _push(address token, address to, uint256 amount) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
