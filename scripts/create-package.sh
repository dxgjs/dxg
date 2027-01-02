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

# Escape description for sed replacement (used in other template files)
# We need to escape: forward slash, backslash, ampersand
SED_DESCRIPTION=$(printf '%s' "${DESCRIPTION}" | sed 's/[/\\&]/\\&/g')

# Copy and render template files (except package.json which we handle with Node.js)
for template in "${TEMPLATE_DIR}"/*; do
  filename=$(basename "${template}")
  output="${PACKAGE_DIR}/${filename}"

  # Skip package.json - we'll generate it with Node.js for proper JSON escaping
  if [ "${filename}" = "package.json" ]; then
    continue
  fi

  # Replace placeholders
  sed -e "s/{{name}}/${PACKAGE_NAME}/g" \
      -e "s/{{description}}/${SED_DESCRIPTION}/g" \
      "${template}" > "${output}"

  echo "Created: ${output}"
done

# Generate package.json using Node.js for reliable JSON escaping
# Use Node.js for base64 encoding to avoid shell dependency
DESC_B64=$(node -e "console.log(Buffer.from(process.argv[1], 'utf-8').toString('base64'))" "${DESCRIPTION}")

node -e "
const fs = require('fs');
const path = require('path');
const packageName = process.argv[1];
const description = Buffer.from(process.argv[2], 'base64').toString('utf-8');
const templateDir = process.argv[3];
const outputDir = process.argv[4];
const templatePath = path.join(templateDir, 'package.json');
const outputPath = path.join(outputDir, 'package.json');
const template = fs.readFileSync(templatePath, 'utf-8');
// JSON-escape the description for safe insertion into JSON string
const escapedDescription = JSON.stringify(description).slice(1, -1);
const rendered = template
  .replace(/\{\{name\}\}/g, packageName)
  .replace(/\{\{description\}\}/g, escapedDescription);
fs.writeFileSync(outputPath, rendered);
// Normalize path separators for consistent output
const displayPath = outputPath.replace(/\\\\/g, '/');
console.log('Created: ' + displayPath);
" "${PACKAGE_NAME}" "${DESC_B64}" "${TEMPLATE_DIR}" "${PACKAGE_DIR}"

# Create basic src/index.ts (no special escaping needed for comments)
cat > "${PACKAGE_DIR}/src/index.ts" << EOF
/**
 * @dxgjs/${PACKAGE_NAME} - ${DESCRIPTION}
 */

export { } from './main';

console.log('${PACKAGE_NAME} loaded');
EOF

echo "Created: ${PACKAGE_DIR}/src/index.ts"

echo ""
echo "Package @dxgjs/${PACKAGE_NAME} created successfully!"
echo ""
echo "Next steps:"
echo "  1. Add exports to ${PACKAGE_DIR}/src/index.ts"
echo "  2. Run 'pnpm install' to link workspace dependencies"
echo "  3. Run 'pnpm --filter=@dxgjs/${PACKAGE_NAME} build' to build"
echo "  4. Run 'pnpm --filter=@dxgjs/${PACKAGE_NAME} test' to test"