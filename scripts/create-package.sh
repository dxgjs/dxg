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

# Copy and render template files
for template in "${TEMPLATE_DIR}"/*; do
  filename=$(basename "${template}")
  output="${PACKAGE_DIR}/${filename}"

  # Replace placeholders
  sed -e "s/{{name}}/${PACKAGE_NAME}/g" \
      -e "s/{{description}}/${DESCRIPTION}/g" \
      "${template}" > "${output}"

  echo "Created: ${output}"
done

# Create basic src/index.ts
cat > "${PACKAGE_DIR}/src/index.ts" << 'EOF'
/**
 * @dxgjs/'${PACKAGE_NAME}' - ${DESCRIPTION}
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