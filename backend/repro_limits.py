from limits.storage import storage_from_string
import os

try:
    print("Attempting to load redis storage...")
    s = storage_from_string("redis://localhost:6379")
    print(f"Success: {s}")
except Exception as e:
    print(f"Error: {e}")
