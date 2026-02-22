import uvicorn
import os
import sys

if __name__ == "__main__":
    print(f"Running with python: {sys.executable}")
    try:
        import markdown2
        print("markdown2 is module found!")
    except ImportError:
        print("markdown2 module NOT found! Please run 'pip install markdown2'")
        
    # Force reload enabled for dev
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
