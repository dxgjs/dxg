#!/usr/bin/env bash
# Create a new DXG package with boilerplate files
# Usage: ./scripts/create-package.sh <package-name> "Description"

set -euo pipefail

if [ $# -lt 2 ]; then
  echo "Usage: $0 <package-name> \"Description\""
  echo "Example: $0 my-package \"My awesome package\""
  exit 1
fi

PACKAGE_NAME="$1"
DESCRIPTION="$2"
PACKAGE_DIR="packages/${PACKAGE_NAME}"
TEMPLATE_DIR=".claude/templates/package"

if [ -d "${PACKAGE_DIR}" ]; then
  echo "Error: Package directory ${PACKAGE_DIR} already exists"
  exit 1
fi

if [ ! -d "${TEMPLATE_DIR}" ]; then
  echo "Error: Template directory ${TEMPLATE_DIR} not found"
  exit 1
fi

echo "Creating package: @dxgjs/${PACKAGE_NAME}"
echo "Description: ${DESCRIPTION}"
echo "Directory: ${PACKAGE_DIR}"

# Create package directory structure
mkdir -p "${PACKAGE_DIR}/src"

# Use Node.js for ALL template rendering to avoid shell injection vulnerabilities
# Pass inputs via base64 encoding and command line arguments

# Generate base64 encoded description once
DESC_B64=$(node -e "console.log(Buffer.from(process.argv[1], 'utf-8').toString('base64'))" "${DESCRIPTION}")

# Render all template files using Node.js
node -e "
const fs = require('fs');
const path = require('path');

const packageName = process.argv[1];
const description = Buffer.from(process.argv[2], 'base64').toString('utf-8');
const templateDir = process.argv[3];
const outputDir = process.argv[4];

const templates = fs.readdirSync(templateDir);

for (const filename of templates) {
  const templatePath = path.join(templateDir, filename);
  const outputPath = path.join(outputDir, filename);

  if (!fs.statSync(templatePath).isFile()) continue;

  let template = fs.readFileSync(templatePath, 'utf-8');

  if (filename === 'package.json') {
    const escapedDescription = JSON.stringify(description).slice(1, -1);
    template = template
      .replace(/\\{\\{name\\}\\}/g, packageName)
      .replace(/\\{\\{description\\}\\}/g, escapedDescription);
  } else {
    const safeDescription = description
      .replace(/\\\\/g, '\\\\\\\\')
      .replace(/\//g, '\\\\/')
      .replace(/&/g, '\\\\&');
    template = template
      .replace(/\\{\\{name\\}\\}/g, packageName)
      .replace(/\\{\\{description\\}\\}/g, safeDescription);
  }

  fs.writeFileSync(outputPath, template);
  console.log('Created: ' + outputPath.replace(/\\\\/g, '/'));
}
" "${PACKAGE_NAME}" "${DESC_B64}" "${TEMPLATE_DIR}" "${PACKAGE_DIR}"

# Create basic src/index.ts
node -e "
const fs = require('fs');
const path = require('path');

const packageName = process.argv[1];
const description = Buffer.from(process.argv[2], 'base64').toString('utf-8');
const outputDir = process.argv[3];
const indexPath = path.join(outputDir, 'src', 'index.ts');
const content = '/**\\n * @dxgjs/' + packageName + ' - ' + description + '\\n */\\n\\nexport { } from \'./main\';\n\\nconsole.log(\'' + packageName + ' loaded\');\n';
fs.writeFileSync(indexPath, content);
console.log('Created: ' + indexPath.replace(/\\\\/g, '/'));
" "${PACKAGE_NAME}" "${DESC_B64}" "${PACKAGE_DIR}"

echo ""
echo "Package @dxgjs/${PACKAGE_NAME} created successfully!"
echo ""
echo "Next steps:"
echo "  1. Add exports to ${PACKAGE_DIR}/src/index.ts"
echo "  2. Run 'pnpm install' to link workspace dependencies"
echo "  3. Run 'pnpm --filter=@dxgjs/${PACKAGE_NAME} build' to build"
echo "  4. Run 'pnpm --filter=@dxgjs/${PACKAGE_NAME} test' to test"