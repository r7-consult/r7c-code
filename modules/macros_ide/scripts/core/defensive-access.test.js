/**
 * Isolated Test Suite for DefensiveAccess Helper
 *
 * Purpose: Validate DefensiveAccess methods work correctly in isolation
 * Run: node defensive-access.test.js (or in browser console)
 *
 * Tests:
 * 1. safelyAccessDependency() - with success, failure, and fallback scenarios
 * 2. isDependencyAvailable() - with available, unavailable, and nested dependencies
 * 3. waitForDependency() - with immediate, delayed, and timeout scenarios
 */

// Mock window object for Node.js testing
if (typeof window === 'undefined') {
	global.window = {
		testDependency: { value: 42 },
		debug: {
			info: (...args) => console.log('[DEBUG INFO]', ...args),
			warn: (...args) => console.warn('[DEBUG WARN]', ...args),
			error: (...args) => console.error('[DEBUG ERROR]', ...args)
		}
	};
}

// Load DefensiveAccess (assuming module.exports pattern)
// If running in browser, DefensiveAccess is already global
let DefensiveAccess;
if (typeof window !== 'undefined' && typeof window.DefensiveAccess !== 'undefined') {
	DefensiveAccess = window.DefensiveAccess;
} else {
	// For Node.js: load the module
	try {
		// defensive-access.js exports the class directly: module.exports = DefensiveAccess
		DefensiveAccess = require('./defensive-access.js');
	} catch (err) {
		console.error('Failed to load DefensiveAccess:', err.message);
		console.log('Run this test in browser or ensure module.exports is configured');
		if (typeof process !== 'undefined') {
			process.exit(1);
		}
	}
}

// Test utilities
let testsPassed = 0;
let testsFailed = 0;

function assert(condition, testName) {
	if (condition) {
		console.log(`✅ PASS: ${testName}`);
		testsPassed++;
	} else {
		console.error(`❌ FAIL: ${testName}`);
		testsFailed++;
	}
}

function assertEquals(actual, expected, testName) {
	if (actual === expected) {
		console.log(`✅ PASS: ${testName}`);
		testsPassed++;
	} else {
		console.error(`❌ FAIL: ${testName}`);
		console.error(`   Expected: ${expected}`);
		console.error(`   Actual:   ${actual}`);
		testsFailed++;
	}
}

// Test Suite
console.log('\n=== DefensiveAccess Test Suite ===\n');

// --- Test 1: safelyAccessDependency() ---
console.log('--- Test 1: safelyAccessDependency() ---');

// Test 1.1: Success case - dependency exists and accessor succeeds
const result1 = DefensiveAccess.safelyAccessDependency(
	'testDependency',
	(dep) => dep.value,
	null,
	'Test1.1'
);
assertEquals(result1, 42, 'safelyAccessDependency returns correct value');

// Test 1.2: Fallback case - dependency missing
const result2 = DefensiveAccess.safelyAccessDependency(
	'nonExistentDependency',
	(dep) => dep.value,
	'fallback',
	'Test1.2'
);
assertEquals(result2, 'fallback', 'safelyAccessDependency returns fallback for missing dependency');

// Test 1.3: Error handling - accessor throws error
const result3 = DefensiveAccess.safelyAccessDependency(
	'testDependency',
	(dep) => { throw new Error('Test error'); },
	'error_fallback',
	'Test1.3'
);
assertEquals(result3, 'error_fallback', 'safelyAccessDependency returns fallback when accessor throws');

// Test 1.4: Undefined result handling - accessor returns undefined
const result4 = DefensiveAccess.safelyAccessDependency(
	'testDependency',
	(dep) => undefined,
	'undefined_fallback',
	'Test1.4'
);
assertEquals(result4, 'undefined_fallback', 'safelyAccessDependency returns fallback when accessor returns undefined');

// Test 1.5: Null result handling - accessor returns null (valid return)
const result5 = DefensiveAccess.safelyAccessDependency(
	'testDependency',
	(dep) => null,
	'null_fallback',
	'Test1.5'
);
assertEquals(result5, null, 'safelyAccessDependency treats null as valid return value');

// --- Test 2: isDependencyAvailable() ---
console.log('\n--- Test 2: isDependencyAvailable() ---');

// Test 2.1: Available dependency
const available1 = DefensiveAccess.isDependencyAvailable('testDependency');
assert(available1 === true, 'isDependencyAvailable returns true for existing dependency');

// Test 2.2: Unavailable dependency
const available2 = DefensiveAccess.isDependencyAvailable('nonExistentDependency');
assert(available2 === false, 'isDependencyAvailable returns false for missing dependency');

// Test 2.3: Nested dependency - top-level check only (nested paths not supported)
window.nested = { child: { value: 123 } };
const available3 = DefensiveAccess.isDependencyAvailable('nested');
assert(available3 === true, 'isDependencyAvailable returns true for top-level nested object');

// Test 2.4: Note - Nested path checking (e.g., 'nested.child.value') is not supported
// The current implementation only checks top-level window properties
console.log('ℹ️  Note: Nested path checking (e.g., "obj.prop.sub") not supported by isDependencyAvailable');

// --- Test 3: waitForDependency() ---
console.log('\n--- Test 3: waitForDependency() ---');

// Test 3.1: Immediate availability
(async () => {
	const start = Date.now();
	const result = await DefensiveAccess.waitForDependency('testDependency', 1000, 50);
	const elapsed = Date.now() - start;

	assert(result && result.value === 42, 'waitForDependency resolves with dependency for immediately available');
	assert(elapsed < 100, 'waitForDependency resolves quickly for immediate availability');

	// Test 3.2: Delayed availability
	setTimeout(() => {
		window.delayedDependency = { ready: true };
	}, 200);

	const start2 = Date.now();
	const result2 = await DefensiveAccess.waitForDependency('delayedDependency', 1000, 50);
	const elapsed2 = Date.now() - start2;

	assert(result2 && result2.ready === true, 'waitForDependency resolves with dependency for delayed availability');
	assert(elapsed2 >= 200 && elapsed2 < 300, 'waitForDependency waits appropriate time for delayed dependency');

	// Test 3.3: Timeout scenario (should reject with error)
	const start3 = Date.now();
	let timeoutCaught = false;
	try {
		await DefensiveAccess.waitForDependency('neverAvailableDependency', 300, 50);
	} catch (error) {
		timeoutCaught = true;
	}
	const elapsed3 = Date.now() - start3;

	assert(timeoutCaught === true, 'waitForDependency rejects (throws) after timeout');
	assert(elapsed3 >= 300 && elapsed3 < 400, 'waitForDependency respects timeout setting');

	// Print summary
	console.log('\n=== Test Summary ===');
	console.log(`✅ Passed: ${testsPassed}`);
	console.log(`❌ Failed: ${testsFailed}`);
	console.log(`📊 Total:  ${testsPassed + testsFailed}`);

	if (testsFailed === 0) {
		console.log('\n🎉 All tests passed!');
	} else {
		console.log(`\n⚠️  ${testsFailed} test(s) failed`);
		if (typeof process !== 'undefined') {
			process.exit(1);
		}
	}
})();
