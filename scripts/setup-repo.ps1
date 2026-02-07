#!/usr/bin/env powershell

<#
.SYNOPSIS
Setup script to initialize visibility-analytics as a standalone private repository

.DESCRIPTION
This script prepares the visibility-analytics codebase for deployment as a separate private repository

.EXAMPLE
./setup-repo.ps1 -RepositoryUrl "https://github.com/your-org/visibility-analytics.git"
#>

param(
    [Parameter(Mandatory=$true)]
    [string]$RepositoryUrl,
    
    [Parameter(Mandatory=$false)]
    [string]$RepositoryName = "visibility-analytics",
    
    [Parameter(Mandatory=$false)]
    [switch]$GitHubCLI = $false
)

# Colors for output
$Success = @{ForegroundColor = "Green"}
$Warning = @{ForegroundColor = "Yellow"}
$ErrorColor = @{ForegroundColor = "Red"}
$Info = @{ForegroundColor = "Cyan"}

Write-Host "`n🚀 Initializing $RepositoryName Private Repository" @Info

# 1. Verify current directory structure
Write-Host "`n📋 Verifying directory structure..." @Info
$requiredFiles = @(
    "package.json",
    "README.md",
    ".env.example",
    "src/workers/index-notification.mjs",
    "config/wrangler.toml",
    "docs/NOTIFICATION_SETUP.md"
)

$missingFiles = @()
foreach ($file in $requiredFiles) {
    if (-not (Test-Path $file)) {
        $missingFiles += $file
    }
}

if ($missingFiles.count -gt 0) {
    Write-Host "❌ Missing files:" @ErrorColor
    $missingFiles | ForEach-Object { Write-Host "   - $_" @ErrorColor }
    Write-Host "`n⚠️  Proceeding anyway (some files may not be required)" @Warning
} else {
    Write-Host "✅ All required files present" @Success
}

# 2. Initialize git repository
Write-Host "`n📦 Initializing git repository..." @Info

if (Test-Path ".git") {
    Write-Host "ℹ️  Git repository already exists, skipping initialization" @Warning
} else {
    git init
    if ($LASTEXITCODE -eq 0) {
        Write-Host "✅ Git initialized" @Success
    } else {
        Write-Host "❌ Git initialization failed" @ErrorColor
        exit 1
    }
}

# 3. Add remote repository
Write-Host "`n🔗 Adding remote repository..." @Info
git remote add origin $RepositoryUrl
if ($LASTEXITCODE -eq 0) {
    Write-Host "✅ Remote repository added: $RepositoryUrl" @Success
} else {
    Write-Host "⚠️  Remote may already exist, updating..." @Warning
    git remote set-url origin $RepositoryUrl
}

# 4. Create .gitignore if not present
Write-Host "`n🚫 Setting up .gitignore..." @Info
if (-not (Test-Path ".gitignore")) {
    Write-Host "Creating .gitignore..." @Info
    @"
# Dependencies
node_modules/
.env
.env.local
.env.*.local

# Build outputs
dist/
build/
*.bundle.js
*.bundle.css

# IDE
.vscode/
.idea/
*.swp
*.swo
*~
.DS_Store

# Logs
logs/
*.log
npm-debug.log*

# Cloudflare
.wrangler/
wrangler.toml.local

# OS
Thumbs.db
.DS_Store

# Testing
coverage/
.nyc_output/

# Temp files
*.tmp
*.temp
~*
"@ | Out-File -FilePath ".gitignore" -Encoding UTF8
    Write-Host "✅ .gitignore created" @Success
} else {
    Write-Host "ℹ️  .gitignore already exists" @Info
}

# 5. Create .gitattributes for consistent line endings
Write-Host "`n📝 Setting up .gitattributes..." @Info
if (-not (Test-Path ".gitattributes")) {
    @"
# Auto detect text files and normalize line endings to LF
* text=auto

# JavaScript
*.js text eol=lf
*.mjs text eol=lf
*.json text eol=lf

# Markdown
*.md text eol=lf

# Shell scripts
*.sh text eol=lf

# TOML
*.toml text eol=lf
"@ | Out-File -FilePath ".gitattributes" -Encoding UTF8
    Write-Host "✅ .gitattributes created" @Success
} else {
    Write-Host "ℹ️  .gitattributes already exists" @Info
}

# 6. Create GitHub specific files
Write-Host "`n🐙 Creating GitHub configuration files..." @Info

# Create .github/workflows directory
if (-not (Test-Path ".github/workflows")) {
    New-Item -ItemType Directory -Path ".github/workflows" -Force | Out-Null
    Write-Host "✅ .github/workflows directory created" @Success
}

# 7. Initial commit
Write-Host "`n💾 Creating initial commit..." @Info
git add .
git status

Write-Host "`n" @Info
$response = Read-Host "Ready to commit? (yes/no)"

if ($response -eq "yes") {
    git commit -m "Initial commit: AI-powered notification system for SEO analytics"
    if ($LASTEXITCODE -eq 0) {
        Write-Host "✅ Initial commit created" @Success
    } else {
        Write-Host "ℹ️  Commit may have been skipped (no changes)" @Warning
    }
} else {
    Write-Host "Commit skipped" @Warning
}

# 8. Push to remote
Write-Host "`n🚀 Next steps:" @Info
Write-Host "
1. Create private repository on GitHub/GitLab/Gitea

2. Push to remote:
   git branch -M main
   git push -u origin main

3. Set up branch protection rules on repository settings

4. Add collaborators with appropriate permissions

5. Configure Cloudflare deployment:
   - Add secrets to GitHub Actions or repository settings
   - Set up GITHUB_TOKEN, CLOUDFLARE_ACCOUNT_ID, etc.

6. Deploy Worker:
   npm run deploy
"

Write-Host "`n✅ Repository setup complete!" @Success
Write-Host "`n📚 Documentation:" @Info
Write-Host "   - Setup: docs/NOTIFICATION_SETUP.md"
Write-Host "   - Integration: docs/INTEGRATION.md"
Write-Host "   - Architecture: docs/ARCHITECTURE.md"
