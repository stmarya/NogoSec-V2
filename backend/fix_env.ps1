
Write-Host "Setting up Python Environment for Backend..."

# 1. Check if .venv exists and remove it
if (Test-Path ".venv") {
    Write-Host "Removing existing .venv..."
    $item = Get-Item ".venv"
    # Rename first to avoid lock issues if any process is holding it
    Rename-Item ".venv" ".venv_old" -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force ".venv_old" -ErrorAction SilentlyContinue
    if (Test-Path ".venv") {
        Remove-Item -Recurse -Force ".venv"
    }
}

# 2. Create new venv
Write-Host "Creating new virtual environment..."
python -m venv .venv

# 3. Upgrade pip
Write-Host "Upgrading pip..."
.\.venv\Scripts\python.exe -m pip install --upgrade pip

# 4. Install requirements
Write-Host "Installing requirements..."
.\.venv\Scripts\pip install -r requirements.txt

Write-Host "Environment setup complete!"
Write-Host "To start the server, run: .\start_backend.ps1"
