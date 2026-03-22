import base64
import hashlib

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.exceptions import InvalidSignature


def device_id_from_public_key(public_key_b64: str) -> str:
    """Compute the device ID: SHA-256 hex of the DER-encoded public key."""
    der = base64.b64decode(public_key_b64)
    return hashlib.sha256(der).hexdigest()


def verify_signature(public_key_b64: str, data: bytes, signature_b64: str) -> bool:
    """
    Verify an ECDSA P-256 SHA-256 signature.

    Args:
        public_key_b64: Base64-encoded DER SubjectPublicKeyInfo public key.
        data: The raw bytes that were signed (the gzip-compressed request body).
        signature_b64: Base64-encoded DER ECDSA signature.

    Returns:
        True if the signature is valid, False otherwise.
    """
    try:
        der = base64.b64decode(public_key_b64)
        sig = base64.b64decode(signature_b64)
        public_key = serialization.load_der_public_key(der)
        public_key.verify(sig, data, ec.ECDSA(hashes.SHA256()))
        return True
    except (InvalidSignature, Exception):
        return False
