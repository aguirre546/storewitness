"""Windows package entry point. Credentials enter scanner subprocesses only on stdin."""
import sys

if '--scan' in sys.argv:
    from scanner import main
else:
    from app import main

if __name__ == '__main__':
    main()
