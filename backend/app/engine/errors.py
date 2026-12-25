class ToolError(Exception):
    """A problem worth explaining to the user. The status is for the web API."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message
