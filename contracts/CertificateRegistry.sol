// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Prototype registry. Only the configured issuer may write.
/// Personal information and PDFs are deliberately kept off-chain.
contract CertificateRegistry {
    // Only the wallet that deployed this contract can issue or revoke credentials.
    address public immutable issuer;
    // Store the document fingerprint, blockchain timestamp and validity status.
    struct Credential {
        bytes32 documentHash;
        uint64 issuedAt;
        bool revoked;
    }
    // The UUID uniquely identifies each certificate. No student details are stored here.
    mapping(string => Credential) private credentials;
    event Issued(string id, bytes32 documentHash, address indexed issuer);
    event Revoked(string id);

    constructor() { issuer = msg.sender; }
    modifier onlyIssuer() {
        require(msg.sender == issuer, "Unauthorized issuer");
        _;
    }
    // Reject reused certificate IDs and record the fingerprint in a transaction.
    function issue(string calldata id, bytes32 documentHash) external onlyIssuer {
        require(bytes(id).length > 0 && documentHash != bytes32(0), "Invalid credential");
        require(credentials[id].issuedAt == 0, "Duplicate certificate ID");
        credentials[id] = Credential(documentHash, uint64(block.timestamp), false);
        emit Issued(id, documentHash, msg.sender);
    }
    // Keep the original hash and issuance timestamp; only change the validity flag.
    function revoke(string calldata id) external onlyIssuer {
        Credential storage c = credentials[id];
        require(c.issuedAt != 0 && !c.revoked, "Not an active credential");
        c.revoked = true;
        emit Revoked(id);
    }
    // Public read access lets a verifier check the on-chain record without a transaction.
    function get(string calldata id) external view returns (bytes32, uint64, bool) {
        Credential memory c = credentials[id];
        return (c.documentHash, c.issuedAt, c.revoked);
    }
}
