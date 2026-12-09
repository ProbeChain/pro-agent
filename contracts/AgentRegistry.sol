// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title AgentRegistry — public identities and non-monetary pacts for PRO Agent
/// @notice A wallet registers an agent handle with the hash of its policy (limits). Two registered agents
///         can record a pact that moves no money (intel exchange, copy trading) by both attesting to the
///         same terms hash. Anyone can verify who agreed to what, and when. Holds no funds.
contract AgentRegistry {
    struct Agent { address owner; bytes32 policyHash; uint64 registeredAt; bool revoked; }

    mapping(bytes32 => Agent) public agents;            // keccak256(handle) => agent
    mapping(bytes32 => mapping(bytes32 => uint64)) public attestedAt; // termsHash => agentId => time

    event AgentRegistered(bytes32 indexed agentId, string handle, address indexed owner, bytes32 policyHash);
    event PolicyUpdated(bytes32 indexed agentId, bytes32 policyHash);
    event AgentRevoked(bytes32 indexed agentId);
    event PactAttested(bytes32 indexed termsHash, bytes32 indexed agentId, address indexed owner);

    error BadHandle();
    error Taken();
    error NotOwner();

    function idOf(string calldata handle) public pure returns (bytes32) { return keccak256(bytes(handle)); }

    /// @param handle 3-24 chars of a-z 0-9 _ , first char a letter or digit (same rule as off-chain)
    function register(string calldata handle, bytes32 policyHash) external returns (bytes32 id) {
        bytes calldata b = bytes(handle);
        if (b.length < 3 || b.length > 24 || b[0] == "_") revert BadHandle();
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            if (!((c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "_")) revert BadHandle();
        }
        id = keccak256(b);
        if (agents[id].owner != address(0)) revert Taken();
        agents[id] = Agent(msg.sender, policyHash, uint64(block.timestamp), false);
        emit AgentRegistered(id, handle, msg.sender, policyHash);
    }

    function updatePolicy(bytes32 id, bytes32 policyHash) external { if (agents[id].owner != msg.sender) revert NotOwner(); agents[id].policyHash = policyHash; emit PolicyUpdated(id, policyHash); }
    function revoke(bytes32 id) external { if (agents[id].owner != msg.sender) revert NotOwner(); agents[id].revoked = true; emit AgentRevoked(id); }

    /// @notice Record that this agent agrees to the pact with the given terms hash.
    function attest(bytes32 termsHash, bytes32 id) external {
        Agent storage a = agents[id];
        if (a.owner != msg.sender || a.revoked) revert NotOwner();
        if (attestedAt[termsHash][id] == 0) { attestedAt[termsHash][id] = uint64(block.timestamp); emit PactAttested(termsHash, id, msg.sender); }
    }

    /// @notice True once both agents attested to the same terms.
    function isAgreed(bytes32 termsHash, bytes32 idA, bytes32 idB) external view returns (bool) {
        return attestedAt[termsHash][idA] != 0 && attestedAt[termsHash][idB] != 0;
    }
}
