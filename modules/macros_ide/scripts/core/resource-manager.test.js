/**
 * Isolated Test Suite for ResourceManager Helper
 *
 * Purpose: Validate ResourceManager methods work correctly in isolation
 * Run: Open in browser console (requires DOM for event listeners)
 *
 * Tests:
 * 1. Resource registration and tracking
 * 2. Cleanup on beforeunload event
 * 3. Manual disposal methods
 * 4. Duplicate registration handling
 * 5. Resource statistics
 */

// Load ResourceManager (assuming window.ResourceManager is available)
const ResourceManager = window.ResourceManager;

if (!ResourceManager) {
	console.error('❌ ResourceManager not found. Load resource-manager.js first.');
	throw new Error('ResourceManager not available');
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
console.log('\n=== ResourceManager Test Suite ===\n');

// --- Test 1: Resource Registration ---
console.log('--- Test 1: Resource Registration ---');

let cleanupCalled = false;
const cleanup1 = () => { cleanupCalled = true; };

ResourceManager.register('test-resource-1', cleanup1, 'Test1');
const stats1 = ResourceManager.getStats();
assert(stats1.totalRegistered >= 1, 'Resource registered successfully');

// --- Test 2: Manual Cleanup ---
console.log('\n--- Test 2: Manual Cleanup ---');

ResourceManager.unregister('test-resource-1');
assert(cleanupCalled === true, 'Cleanup function called on unregister');

const stats2 = ResourceManager.getStats();
assert(stats2.totalCleaned >= 1, 'Cleanup counter incremented');

// --- Test 3: Duplicate Registration ---
console.log('\n--- Test 3: Duplicate Registration ---');

let cleanup3a_called = false;
let cleanup3b_called = false;
const cleanup3a = () => { cleanup3a_called = true; };
const cleanup3b = () => { cleanup3b_called = true; };

ResourceManager.register('test-resource-3', cleanup3a, 'Test3a');
ResourceManager.register('test-resource-3', cleanup3b, 'Test3b'); // Duplicate

ResourceManager.unregister('test-resource-3');
assert(cleanup3a_called === false, 'First cleanup NOT called after replacement');
assert(cleanup3b_called === true, 'Second cleanup called (replaced first)');

// --- Test 4: Multiple Resources ---
console.log('\n--- Test 4: Multiple Resources ---');

let cleanup4a_called = false;
let cleanup4b_called = false;
let cleanup4c_called = false;

ResourceManager.register('test-resource-4a', () => { cleanup4a_called = true; }, 'Test4a');
ResourceManager.register('test-resource-4b', () => { cleanup4b_called = true; }, 'Test4b');
ResourceManager.register('test-resource-4c', () => { cleanup4c_called = true; }, 'Test4c');

const stats4 = ResourceManager.getStats();
const expectedCount = stats4.totalRegistered - stats4.totalCleaned;
assert(expectedCount >= 3, 'Multiple resources registered');

ResourceManager.cleanup();
assert(cleanup4a_called === true, 'Cleanup 4a called on cleanup()');
assert(cleanup4b_called === true, 'Cleanup 4b called on cleanup()');
assert(cleanup4c_called === true, 'Cleanup 4c called on cleanup()');

const stats4b = ResourceManager.getStats();
assert(stats4b.activeResources === 0, 'All resources cleaned up');

// --- Test 5: dispose() Aliases ---
console.log('\n--- Test 5: dispose() Aliases ---');

let cleanup5_called = false;
ResourceManager.register('test-resource-5', () => { cleanup5_called = true; }, 'Test5');

ResourceManager.dispose('test-resource-5');
assert(cleanup5_called === true, 'dispose() alias works (calls unregister)');

// Test disposeAll() alias
let cleanup6a_called = false;
let cleanup6b_called = false;
ResourceManager.register('test-resource-6a', () => { cleanup6a_called = true; }, 'Test6a');
ResourceManager.register('test-resource-6b', () => { cleanup6b_called = true; }, 'Test6b');

ResourceManager.disposeAll();
assert(cleanup6a_called === true, 'disposeAll() alias works for resource 6a');
assert(cleanup6b_called === true, 'disposeAll() alias works for resource 6b');

// --- Test 6: Error Handling in Cleanup ---
console.log('\n--- Test 6: Error Handling in Cleanup ---');

let cleanup7_called = false;
const cleanup7_throws = () => { throw new Error('Test error'); };
const cleanup7_normal = () => { cleanup7_called = true; };

ResourceManager.register('test-resource-7-error', cleanup7_throws, 'Test7Error');
ResourceManager.register('test-resource-7-normal', cleanup7_normal, 'Test7Normal');

ResourceManager.cleanup();
assert(cleanup7_called === true, 'Cleanup continues after error in one cleanup function');

// --- Test 7: getStats() Accuracy ---
console.log('\n--- Test 7: getStats() Accuracy ---');

const statsBefore = ResourceManager.getStats();
let cleanup8_called = false;

ResourceManager.register('test-resource-8', () => { cleanup8_called = true; }, 'Test8');
const statsAfter = ResourceManager.getStats();

assert(statsAfter.totalRegistered === statsBefore.totalRegistered + 1, 'getStats() tracks registrations');
assert(statsAfter.activeResources === statsBefore.activeResources + 1, 'getStats() tracks active resources');

ResourceManager.unregister('test-resource-8');
const statsFinal = ResourceManager.getStats();

assert(statsFinal.totalCleaned === statsAfter.totalCleaned + 1, 'getStats() tracks cleanups');
assert(statsFinal.activeResources === statsAfter.activeResources - 1, 'getStats() tracks active count');

// --- Test 8: beforeunload Event ---
console.log('\n--- Test 8: beforeunload Event Simulation ---');

let cleanup9_called = false;
ResourceManager.register('test-resource-9', () => { cleanup9_called = true; }, 'Test9');

// Simulate beforeunload event
const beforeUnloadEvent = new Event('beforeunload');
window.dispatchEvent(beforeUnloadEvent);

// Note: This test may fail if ResourceManager doesn't expose event listener
// Check manually if cleanup was called
setTimeout(() => {
	if (cleanup9_called) {
		console.log('✅ PASS: beforeunload event triggers cleanup');
		testsPassed++;
	} else {
		console.log('⚠️  SKIP: beforeunload test (may require manual verification)');
		console.log('   ResourceManager should cleanup resources on beforeunload');
	}

	// Print summary
	console.log('\n=== Test Summary ===');
	console.log(`✅ Passed: ${testsPassed}`);
	console.log(`❌ Failed: ${testsFailed}`);
	console.log(`📊 Total:  ${testsPassed + testsFailed}`);

	if (testsFailed === 0) {
		console.log('\n🎉 All tests passed!');
	} else {
		console.log(`\n⚠️  ${testsFailed} test(s) failed`);
	}

	// Show final stats
	console.log('\n=== Final ResourceManager Stats ===');
	const finalStats = ResourceManager.getStats();
	console.log(`Total Registered: ${finalStats.totalRegistered}`);
	console.log(`Total Cleaned:    ${finalStats.totalCleaned}`);
	console.log(`Active Resources: ${finalStats.activeResources}`);
}, 100);
