from .base import Check, Finding
from .complexity import ComplexityCheck
from .duplication import DuplicationCheck

CHECKS: list[Check] = [ComplexityCheck(), DuplicationCheck()]

__all__ = ["CHECKS", "Check", "Finding"]
