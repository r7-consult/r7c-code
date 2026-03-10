#!/usr/bin/env node

/**
 * @fileoverview Automated Private Fields Conversion Script
 * @description Converts ES2022 private class fields to IE11-compatible WeakMap approach
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

const fs = require('fs');
const path = require('path');

/**
 * Converts private class fields to IE11-compatible WeakMap approach
 * @param {string} content - File content
 * @param {string} className - Class name
 * @returns {string} Converted content
 */
function convertPrivateFields(content, className) {
    // Find all private field declarations
    const privateFieldRegex = /#(\w+)\s*=\s*([^;]+);?/g;
    const privateFields = [];
    let match;
    
    while ((match = privateFieldRegex.exec(content)) !== null) {
        privateFields.push({
            name: match[1],
            initialValue: match[2].trim(),
            fullMatch: match[0]
        });
    }
    
    if (privateFields.length === 0) {
        return content;
    }
    
    console.log(`Converting ${privateFields.length} private fields in class ${className}`);
    
    // Build private properties setup
    const fieldNames = privateFields.map(field => `'${field.name}'`).join(',\n    ');
    const privatePropsSetup = `
// Create private properties for browser compatibility
const _private = createPrivateProperties(${className}, [
    ${fieldNames}
]);`;
    
    // Add import for createPrivateProperties
    let result = content;
    if (!result.includes('createPrivateProperties')) {
        const importRegex = /import\s+{[^}]+}\s+from\s+['"][^'"]+['"];/g;
        const lastImportMatch = [...result.matchAll(importRegex)].pop();
        
        if (lastImportMatch) {
            const insertIndex = lastImportMatch.index + lastImportMatch[0].length;
            result = result.slice(0, insertIndex) + 
                    "\nimport { createPrivateProperties } from '../utils/private-properties.js';" +
                    result.slice(insertIndex);
        }
    }
    
    // Insert private properties setup before class declaration
    const classRegex = new RegExp(`class\\s+${className}\\s*{`, 'g');
    result = result.replace(classRegex, privatePropsSetup + '\n\nclass ' + className + ' {');
    
    // Remove private field declarations
    privateFields.forEach(field => {
        const fieldRegex = new RegExp(`\\s*#${field.name}\\s*=\\s*[^;]+;?`, 'g');
        result = result.replace(fieldRegex, '');
    });
    
    // Replace private field access patterns
    privateFields.forEach(field => {
        // Replace this.#field with _private.field.get(this)
        const getRegex = new RegExp(`this\\.#${field.name}\\b`, 'g');
        result = result.replace(getRegex, `_private.${field.name}.get(this)`);
        
        // Replace this.#field = value with _private.field.set(this, value)
        const setRegex = new RegExp(`this\\.#${field.name}\\s*=\\s*([^;\\n]+)`, 'g');
        result = result.replace(setRegex, `_private.${field.name}.set(this, $1)`);
    });
    
    // Add field initialization in constructor
    const constructorRegex = /constructor\s*\([^)]*\)\s*{/;
    const constructorMatch = result.match(constructorRegex);
    
    if (constructorMatch) {
        const initCode = privateFields.map(field => {
            let initValue = field.initialValue;
            
            // Handle common initialization patterns
            if (initValue === 'new Map()') {
                initValue = 'new Map()';
            } else if (initValue === 'new WeakMap()') {
                initValue = 'new WeakMap()';
            } else if (initValue === 'new Set()') {
                initValue = 'new Set()';
            } else if (initValue === '[]') {
                initValue = '[]';
            } else if (initValue === '{}') {
                initValue = '{}';
            } else if (initValue === 'null') {
                initValue = 'null';
            } else if (initValue === 'false' || initValue === 'true') {
                initValue = initValue;
            } else if (/^\d+$/.test(initValue)) {
                initValue = initValue;
            } else {
                // For complex initializations, use the original value
                initValue = initValue;
            }
            
            return `        _private.${field.name}.set(this, ${initValue});`;
        }).join('\n');
        
        const insertIndex = constructorMatch.index + constructorMatch[0].length;
        result = result.slice(0, insertIndex) + 
                '\n        // Initialize private properties for browser compatibility\n' +
                initCode + '\n' +
                result.slice(insertIndex);
    }
    
    // Convert private method calls (# prefix to _ prefix)
    const privateMethodRegex = /this\.#(\w+)\(/g;
    result = result.replace(privateMethodRegex, 'this._$1(');
    
    // Convert private method declarations (# prefix to _ prefix)
    const privateMethodDeclRegex = /#(\w+)\s*\(/g;
    result = result.replace(privateMethodDeclRegex, '_$1(');
    
    return result;
}

/**
 * Extracts class name from file content
 * @param {string} content - File content
 * @returns {string|null} Class name
 */
function extractClassName(content) {
    const classMatch = content.match(/class\s+(\w+)/);
    return classMatch ? classMatch[1] : null;
}

/**
 * Processes a single file
 * @param {string} filePath - Path to the file
 */
function processFile(filePath) {
    try {
        const content = fs.readFileSync(filePath, 'utf8');
        
        // Check if file has private fields
        if (!content.includes('#')) {
            return;
        }
        
        const className = extractClassName(content);
        if (!className) {
            console.log(`Skipping ${filePath}: No class found`);
            return;
        }
        
        const convertedContent = convertPrivateFields(content, className);
        
        if (convertedContent !== content) {
            // Create backup
            const backupPath = filePath + '.backup';
            fs.writeFileSync(backupPath, content);
            
            // Write converted content
            fs.writeFileSync(filePath, convertedContent);
            console.log(`✅ Converted ${filePath} (backup: ${backupPath})`);
        } else {
            console.log(`⏭️  No changes needed for ${filePath}`);
        }
    } catch (error) {
        console.error(`❌ Error processing ${filePath}:`, error.message);
    }
}

/**
 * Recursively finds JavaScript files
 * @param {string} dir - Directory to search
 * @returns {string[]} Array of file paths
 */
function findJSFiles(dir) {
    const files = [];
    const entries = fs.readdirSync(dir);
    
    for (const entry of entries) {
        const fullPath = path.join(dir, entry);
        const stat = fs.statSync(fullPath);
        
        if (stat.isDirectory() && !entry.startsWith('.') && entry !== 'node_modules') {
            files.push(...findJSFiles(fullPath));
        } else if (stat.isFile() && entry.endsWith('.js') && !entry.includes('.test.') && !entry.includes('.spec.')) {
            files.push(fullPath);
        }
    }
    
    return files;
}

/**
 * Main execution
 */
function main() {
    const srcDir = path.join(__dirname, '../src');
    
    if (!fs.existsSync(srcDir)) {
        console.error('Source directory not found:', srcDir);
        process.exit(1);
    }
    
    console.log('🔄 Converting private class fields to IE11-compatible format...\n');
    
    const jsFiles = findJSFiles(srcDir);
    const filesWithPrivateFields = jsFiles.filter(file => {
        const content = fs.readFileSync(file, 'utf8');
        return content.includes('#') && content.includes('class ');
    });
    
    console.log(`Found ${filesWithPrivateFields.length} files with private fields:\n`);
    filesWithPrivateFields.forEach(file => console.log(`  - ${path.relative(srcDir, file)}`));
    console.log('');
    
    filesWithPrivateFields.forEach(processFile);
    
    console.log('\n✨ Conversion complete!');
    console.log('\n📝 Next steps:');
    console.log('1. Test the converted files');
    console.log('2. Run the build process');
    console.log('3. Test in IE11 browser');
    console.log('4. Remove .backup files if everything works');
}

// Run if called directly
if (require.main === module) {
    main();
}

module.exports = {
    convertPrivateFields,
    extractClassName,
    processFile,
    findJSFiles
};