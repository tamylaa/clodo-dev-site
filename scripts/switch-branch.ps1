<#
.SYNOPSIS
    Switch between main (production) and product (Shopify SEO) branches.
.DESCRIPTION
    Safely switches branches with stash protection for uncommitted work.
    Use this instead of raw git commands to avoid losing work.
.PARAMETER Branch
    Target branch: 'main' or 'product'
.EXAMPLE
    .\scripts\switch-branch.ps1 main
    .\scripts\switch-branch.ps1 product
#>

param(
    [Parameter(Mandatory=$true, Position=0)]
    [ValidateSet('main', 'product')]
    [string]$Branch
)

$currentBranch = git rev-parse --abbrev-ref HEAD
if ($currentBranch -eq $Branch) {
    Write-Host "Already on branch '$Branch'" -ForegroundColor Yellow
    exit 0
}

# Check for uncommitted changes
$status = git status --porcelain
if ($status) {
    Write-Host "Uncommitted changes detected on '$currentBranch':" -ForegroundColor Yellow
    git status --short
    Write-Host ""
    
    $choice = Read-Host "Stash changes before switching? (y/n/c=commit)"
    switch ($choice.ToLower()) {
        'y' {
            $stashMsg = "auto-stash from $currentBranch at $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
            git stash push -m $stashMsg --include-untracked
            Write-Host "Changes stashed: $stashMsg" -ForegroundColor Green
        }
        'c' {
            $commitMsg = Read-Host "Commit message"
            if (-not $commitMsg) { $commitMsg = "WIP on $currentBranch" }
            git add -A
            git commit -m $commitMsg
            Write-Host "Changes committed." -ForegroundColor Green
        }
        default {
            Write-Host "Aborted. Commit or stash your changes first." -ForegroundColor Red
            exit 1
        }
    }
}

git checkout $Branch
if ($LASTEXITCODE -eq 0) {
    Write-Host ""
    Write-Host "Switched to '$Branch'" -ForegroundColor Green
    Write-Host "Latest commit:" -ForegroundColor Cyan
    git log --oneline -1
    
    # Check if there are stashed changes for this branch
    $stashes = git stash list | Select-String "auto-stash from $Branch"
    if ($stashes) {
        Write-Host ""
        Write-Host "You have stashed changes from this branch:" -ForegroundColor Yellow
        $stashes | ForEach-Object { Write-Host "  $_" }
        $pop = Read-Host "Pop most recent stash? (y/n)"
        if ($pop.ToLower() -eq 'y') {
            git stash pop
            Write-Host "Stash applied." -ForegroundColor Green
        }
    }
} else {
    Write-Host "Failed to switch branch!" -ForegroundColor Red
    exit 1
}
