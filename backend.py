"""Development entry point for the transit tracker backend."""

from backend.app import main


def run() -> None:
    """Run the Flask development server."""
    main()


if __name__ == "__main__":
    run()