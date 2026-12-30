"""Password hashing and verification for student accounts."""

import base64
import hashlib
import hmac
import logging
import os

logger = logging.getLogger(__name__)

_PBKDF2_ALGO = "sha256"
_PBKDF2_LABEL = "pbkdf2-sha256"
_PBKDF2_ITERATIONS = 600_000
_PBKDF2_SALT_LEN = 16
_PBKDF2_PREFIX = f"${_PBKDF2_LABEL}$"


class PwdUtil:
    @staticmethod
    def hash_password(password: str) -> str:
        salt = os.urandom(_PBKDF2_SALT_LEN)
        dk = hashlib.pbkdf2_hmac(_PBKDF2_ALGO, password.encode(), salt, _PBKDF2_ITERATIONS)
        return f"{_PBKDF2_PREFIX}{_PBKDF2_ITERATIONS}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"

    @staticmethod
    def verify_password(plain_password: str, password_hash: str) -> bool:
        """校验口令。

        - 使用常量时间比较，避免通过响应耗时逐字节猜测派生密钥；
        - 仅捕获格式类异常，并把异常信息落到日志（静默 False 会掩盖
          哈希格式损坏/算法不匹配，导致用户永远无法登录而无人知晓）。
        """
        try:
            _, label, iters_str, salt_b64, hash_b64 = password_hash.split("$")
            if label != _PBKDF2_LABEL:
                raise ValueError(f"未知的口令算法标识: {label!r}")
            iterations = int(iters_str)
            if not 1_000 <= iterations <= 10_000_000:
                raise ValueError(f"非法的迭代次数: {iterations}")
            salt = base64.b64decode(salt_b64, validate=True)
            expected = base64.b64decode(hash_b64, validate=True)
            derived = hashlib.pbkdf2_hmac(_PBKDF2_ALGO, plain_password.encode(), salt, iterations)
            return hmac.compare_digest(derived, expected)
        except (ValueError, TypeError) as e:
            logger.error(f"口令格式非法，无法校验（该用户需重置密码）: {e}")
            return False
