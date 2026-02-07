#!/bin/bash

# Setup script to initialize visibility-analytics as a standalone private repository
# Usage: ./setup-repo.sh "https://github.com/your-org/visibility-analytics.git"

REPOSITORY_URL="${1:?Error: Repository URL required}"
REPOSITORY_NAME="${2:-visibility-analytics}"

echo ""
echo "🚀 Initializing $REPOSITORY_NAME Private Repository"
echo ""

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

# 1. Verify required files
echo -e "${CYAN}📋 Verifying directory structure...${NC}"
REQUIRED_FILES=(
    "package.json"
    "README.md"
    ".env.example"
    "src/workers/index-notification.mjs"
    "config/wrangler.toml"
    "docs/NOTIFICATION_SETUP.md"
)

MISSING=0
for file in "${REQUIRED_FILES[@]}"; do
    if [ ! -f "$file" ]; then
        echo -e "${RED}   ✗ Missing: $file${NC}"
        MISSING=$((MISSING + 1))
    fi
done

if [ $MISSING -eq 0 ]; then
    echo -e "${GREEN}✅ All required files present${NC}"
else
    echo -e "${YELLOW}⚠️  $MISSING file(s) missing, proceeding anyway${NC}"
fi

# 2. Initialize git
echo -e "\n${CYAN}📦 Initializing git repository...${NC}"
if [ -d ".git" ]; then
    echo -e "${YELLOW}ℹ️  Git repository already exists${NC}"
else
    git init
    if [ $? -eq 0 ]; then
        echo -e "${GREEN}✅ Git initialized${NC}"
    else
        echo -e "${RED}❌ Git initialization failed${NC}"
        exit 1
    fi
fi

# 3. Add remote
echo -e "\n${CYAN}🔗 Adding remote repository...${NC}"
git remote add origin "$REPOSITORY_URL" 2>/dev/null || git remote set-url origin "$REPOSITORY_URL"
echo -e "${GREEN}✅ Remote repository configured: $REPOSITORY_URL${NC}"

# 4. Create .gitignore
echo -e "\n${CYAN}🚫 Setting up .gitignore...${NC}"
if [ ! -f ".gitignore" ]; then
    cat > .gitignore << 'EOF'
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
EOF
    echo -e "${GREEN}✅ .gitignore created${NC}"
else
    echo -e "${YELLOW}ℹ️  .gitignore already exists${NC}"
fi

# 5. Create .gitattributes
echo -e "\n${CYAN}📝 Setting up .gitattributes...${NC}"
if [ ! -f ".gitattributes" ]; then
    cat > .gitattributes << 'EOF'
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
EOF
    echo -e "${GREEN}✅ .gitattributes created${NC}"
else
    echo -e "${YELLOW}ℹ️  .gitattributes already exists${NC}"
fi

# 6. Create GitHub workflows directory
echo -e "\n${CYAN}🐙 Creating GitHub configuration files...${NC}"
mkdir -p .github/workflows
echo -e "${GREEN}✅ .github/workflows directory created${NC}"

# 7. Show git status
echo ""
git add .
echo -e "\n${CYAN}Current git status:${NC}"
git status

# 8. Initial commit
echo ""
read -p "Ready to commit? (yes/no): " -r
if [[ $REPLY =~ ^[Yy]$ ]]; then
    git commit -m "Initial commit: AI-powered notification system for SEO analytics"
    if [ $? -eq 0 ]; then
        echo -e "${GREEN}✅ Initial commit created${NC}"
    else
        echo -e "${YELLOW}ℹ️  Commit may have been skipped (no changes)${NC}"
    fi
else
    echo -e "${YELLOW}Commit skipped${NC}"
fi

# 9. Next steps
echo -e "\n${CYAN}🚀 Next steps:${NC}"
echo ""
echo "1. Create private repository on GitHub/GitLab"
echo ""
echo "2. Push to remote:"
echo "   git branch -M main"
echo "   git push -u origin main"
echo ""
echo "3. Set up branch protection (repository settings)"
echo ""
echo "4. Add collaborators with appropriate permissions"
echo ""
echo "5. Configure Cloudflare deployment:"
echo "   - wrangler secret put ANTHROPIC_API_KEY"
echo "   - wrangler secret put EMAIL_API_KEY"
echo "   - wrangler secret put other credentials..."
echo ""
echo "6. Deploy:"
echo "   npm run deploy"
echo ""
echo -e "${GREEN}✅ Repository setup complete!${NC}"
echo ""
echo -e "${CYAN}📚 Documentation:${NC}"
echo "   - Setup: docs/NOTIFICATION_SETUP.md"
echo "   - Integration: docs/INTEGRATION.md"
echo "   - Architecture: docs/ARCHITECTURE.md"
