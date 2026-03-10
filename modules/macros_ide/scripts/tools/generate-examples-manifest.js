#!/usr/bin/env node

/**
 * Generate Examples Manifest
 *
 * Scans resources/examples/ directory structure and generates
 * examples-manifest.json for dynamic example loading.
 *
 * Usage: node modules/macros_ide/scripts/tools/generate-examples-manifest.js
 *
 * Output: resources/examples-manifest.json
 */

const fs = require('fs');
const path = require('path');

// Configuration
const EXAMPLES_DIR = path.join(__dirname, '../../resources/examples');
const OUTPUT_FILE = path.join(__dirname, '../../resources/examples-manifest.json');

/**
 * Recursively scan directory and build structure
 * @param {string} dirPath - Directory to scan
 * @param {string} basePath - Base path for relative paths
 * @returns {Object} Directory structure
 */
function scanDirectory(dirPath, basePath = '') {
  const result = {
    type: 'directory',
    name: path.basename(dirPath),
    path: basePath,
    children: []
  };

  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const relativePath = path.join(basePath, entry.name);

      if (entry.isDirectory()) {
        // Recursively scan subdirectory
        const subDir = scanDirectory(fullPath, relativePath);
        result.children.push(subDir);
      } else if (entry.isFile()) {
        // Add file entry
        const stats = fs.statSync(fullPath);
        result.children.push({
          type: 'file',
          name: entry.name,
          path: relativePath,
          size: stats.size,
          extension: path.extname(entry.name)
        });
      }
    }

    // Sort children: directories first, then files, alphabetically
    result.children.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

  } catch (error) {
    console.error(`Error scanning directory ${dirPath}:`, error.message);
  }

  return result;
}

/**
 * Generate flat category map for quick lookup
 * @param {Object} tree - Directory tree
 * @returns {Object} Category map { categoryName: [files] }
 */
function generateCategoryMap(tree) {
  const categoryMap = {};

  function traverse(node, categoryName = null) {
    if (node.type === 'directory') {
      // First-level directories are categories
      const isCategory = !categoryName;
      const currentCategory = isCategory ? node.name : categoryName;

      for (const child of node.children) {
        traverse(child, currentCategory);
      }
    } else if (node.type === 'file' && categoryName) {
      // Add file to category
      if (!categoryMap[categoryName]) {
        categoryMap[categoryName] = [];
      }
      categoryMap[categoryName].push({
        name: node.name,
        path: node.path,
        size: node.size,
        extension: node.extension
      });
    }
  }

  // Start traversal from children (skip root "examples" node)
  for (const child of tree.children) {
    traverse(child);
  }

  return categoryMap;
}

/**
 * Generate statistics about examples
 * @param {Object} categoryMap - Category map
 * @returns {Object} Statistics
 */
function generateStats(categoryMap) {
  const stats = {
    totalCategories: Object.keys(categoryMap).length,
    totalFiles: 0,
    totalSize: 0,
    categories: {}
  };

  for (const [category, files] of Object.entries(categoryMap)) {
    const categorySize = files.reduce((sum, file) => sum + file.size, 0);
    stats.categories[category] = {
      fileCount: files.length,
      totalSize: categorySize
    };
    stats.totalFiles += files.length;
    stats.totalSize += categorySize;
  }

  return stats;
}

/**
 * Main execution
 */
function main() {
  console.log('🔍 Scanning examples directory...');
  console.log(`   Source: ${EXAMPLES_DIR}`);

  // Check if examples directory exists
  if (!fs.existsSync(EXAMPLES_DIR)) {
    console.error(`❌ Error: Examples directory not found: ${EXAMPLES_DIR}`);
    process.exit(1);
  }

  // Scan directory tree
  const tree = scanDirectory(EXAMPLES_DIR, '');

  // Generate category map
  const categoryMap = generateCategoryMap(tree);

  // Generate statistics
  const stats = generateStats(categoryMap);

  // Create manifest
  const manifest = {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    structure: tree,
    categories: categoryMap,
    statistics: stats
  };

  // Write manifest to file
  console.log('📝 Writing manifest...');
  console.log(`   Output: ${OUTPUT_FILE}`);

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(manifest, null, 2), 'utf8');

  console.log('✅ Manifest generated successfully!');
  console.log('');
  console.log('📊 Statistics:');
  console.log(`   Categories: ${stats.totalCategories}`);
  console.log(`   Total Files: ${stats.totalFiles}`);
  console.log(`   Total Size: ${(stats.totalSize / 1024).toFixed(2)} KB`);
  console.log('');
  console.log('📁 Categories:');
  for (const [category, data] of Object.entries(stats.categories)) {
    console.log(`   - ${category}: ${data.fileCount} files (${(data.totalSize / 1024).toFixed(2)} KB)`);
  }
  console.log('');
  console.log('✨ Done! Manifest saved to resources/examples-manifest.json');
}

// Run main function
try {
  main();
} catch (error) {
  console.error('❌ Fatal error:', error.message);
  console.error(error.stack);
  process.exit(1);
}
