/**
 * @fileoverview Accessible ChatInterface Component for OnlyOffice UI SDK
 * @description WCAG 2.1 compliant chat interface with full accessibility support
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ErrorHandler, ComponentError, ValidationError } from '../../core/error-handler.js';
import { createPrivateProperties } from '../../utils/private-properties.js';
import { 
    accessibility, 
    AriaRoles, 
    AriaProperties, 
    KeyCodes 
} from '../../utils/accessibility.js';
import '../../utils/browser-compatibility.js';

// Create private properties for browser compatibility
const _private = createPrivateProperties(ChatInterface, [
    'element',
    'config',
    'state',
    'eventSystem',
    'stateManager',
    'messageHistory',
    'typingTimer',
    'autoScroll',
    'errorHandler',
    'focusManager',
    'keyboardNav',
    'liveRegion'
]);

/**
 * Accessible ChatInterface Component
 * WCAG 2.1 AA compliant chat interface with comprehensive accessibility support
 */
class ChatInterface {
    /**
     * Creates a new accessible ChatInterface instance
     * @param {Object} options - Component options
     */
    constructor(options) {
        options = options || {};
        
        try {
            // Initialize private properties
            _private.config.set(this, {
                multiConversation: true,
                showTypingIndicator: true,
                enableMarkdown: true,
                maxMessages: 1000,
                autoScroll: true,
                enableAccessibility: true,
                announceMessages: true,
                enableKeyboardShortcuts: true,
                ...options
            });
            
            _private.state.set(this, {
                isConnected: false,
                currentProvider: null,
                conversations: new Map(),
                activeConversation: null,
                messages: [],
                isTyping: false,
                isLoading: false,
                providers: []
            });
            
            _private.messageHistory.set(this, []);
            _private.typingTimer.set(this, null);
            _private.autoScroll.set(this, true);
            
            // Initialize error handler
            var errorHandler = new ErrorHandler({
                logLevel: options.debug ? 'debug' : 'error',
                enableRecovery: true
            });
            _private.errorHandler.set(this, errorHandler);
            
            // Store references
            _private.eventSystem.set(this, options.eventSystem);
            _private.stateManager.set(this, options.stateManager);
            
            // Validate options
            this._validateConstructorOptions(options);
            
            // Setup container and accessibility
            this._setupContainer(options.container);
            this._setupAccessibility();
            this._bindEvents();
            
        } catch (error) {
            throw new ComponentError('ChatInterface', 'constructor', error.message, error);
        }
    }

    /**
     * Initializes the ChatInterface component
     * @returns {Promise<void>}
     */
    initialize() {
        var self = this;
        
        return new Promise(function(resolve, reject) {
            try {
                self._createAccessibleChatStructure();
                self._setupKeyboardNavigation();
                self._setupScreenReaderSupport();
                self._registerWithAccessibilityManager();
                
                var eventSystem = _private.eventSystem.get(self);
                if (eventSystem) {
                    eventSystem.emit('component:initialized', { component: self });
                }
                
                resolve();
            } catch (error) {
                reject(new ComponentError('ChatInterface', 'initialize', error.message, error));
            }
        });
    }

    /**
     * Sends a message
     * @param {string} message - Message to send
     * @param {Object} [options] - Send options
     * @returns {Promise<Object>} Message result
     */
    sendMessage(message, options) {
        var self = this;
        options = options || {};
        
        return new Promise(function(resolve, reject) {
            if (!message || typeof message !== 'string' || message.trim().length === 0) {
                reject(new ValidationError('message', message, { type: 'string', minLength: 1 }));
                return;
            }
            
            var messageObj = {
                id: self._generateMessageId(),
                content: message.trim(),
                role: 'user',
                timestamp: Date.now(),
                status: 'sending'
            };
            
            try {
                self._addMessageToChat(messageObj);
                self._announceMessage('Message sent: ' + message, 'polite');
                
                // Simulate API call (replace with actual implementation)
                setTimeout(function() {
                    messageObj.status = 'sent';
                    self._updateMessageStatus(messageObj);
                    
                    // Simulate response
                    self._simulateResponse(message).then(function(response) {
                        resolve(messageObj);
                    });
                }, 500);
                
            } catch (error) {
                messageObj.status = 'error';
                self._updateMessageStatus(messageObj);
                reject(error);
            }
        });
    }

    /**
     * Adds a message to the chat with accessibility support
     * @param {Object} messageObj - Message object
     * @private
     */
    _addMessageToChat(messageObj) {
        var messages = _private.state.get(this).messages;
        messages.push(messageObj);
        
        var messageElement = this._createAccessibleMessageElement(messageObj);
        var messagesContainer = _private.element.get(this).querySelector('.chat-messages');
        
        if (messagesContainer) {
            messagesContainer.appendChild(messageElement);
            this._scrollToBottom();
        }
        
        // Update message count for screen readers
        this._updateMessageCount();
    }

    /**
     * Creates an accessible message element
     * @param {Object} messageObj - Message object
     * @returns {HTMLElement} Message element
     * @private
     */
    _createAccessibleMessageElement(messageObj) {
        var messageEl = document.createElement('div');
        messageEl.className = 'chat-message chat-message-' + messageObj.role;
        messageEl.setAttribute('role', 'listitem');
        messageEl.setAttribute('aria-label', 
            messageObj.role + ' message: ' + messageObj.content);
        messageEl.id = 'message-' + messageObj.id;
        
        // Add timestamp
        var timeEl = document.createElement('time');
        timeEl.className = 'message-time sr-only';
        timeEl.textContent = new Date(messageObj.timestamp).toLocaleTimeString();
        timeEl.setAttribute('datetime', new Date(messageObj.timestamp).toISOString());
        
        // Add content
        var contentEl = document.createElement('div');
        contentEl.className = 'message-content';
        contentEl.textContent = messageObj.content; // Safe text content (no HTML injection)
        
        // Add status indicator for screen readers
        var statusEl = document.createElement('span');
        statusEl.className = 'message-status sr-only';
        statusEl.textContent = 'Status: ' + messageObj.status;
        statusEl.id = 'status-' + messageObj.id;
        
        messageEl.appendChild(timeEl);
        messageEl.appendChild(contentEl);
        messageEl.appendChild(statusEl);
        
        // Link content to status for screen readers
        contentEl.setAttribute('aria-describedby', statusEl.id);
        
        return messageEl;
    }

    /**
     * Creates the accessible chat structure
     * @private
     */
    _createAccessibleChatStructure() {
        var element = _private.element.get(this);
        if (!element) return;
        
        element.innerHTML = '';
        element.className = 'onlyoffice-chat-interface';
        element.setAttribute('role', 'application');
        element.setAttribute('aria-label', 'Chat Interface');
        
        // Create header with title and controls
        var header = document.createElement('header');
        header.className = 'chat-header';
        header.setAttribute('role', 'banner');
        
        var title = document.createElement('h2');
        title.id = 'chat-title';
        title.textContent = 'Chat Assistant';
        header.appendChild(title);
        
        // Create main chat area
        var main = document.createElement('main');
        main.className = 'chat-main';
        main.setAttribute('role', 'main');
        main.setAttribute('aria-labelledby', 'chat-title');
        
        // Create messages container with proper ARIA attributes
        var messagesContainer = document.createElement('div');
        messagesContainer.className = 'chat-messages';
        messagesContainer.setAttribute('role', 'log');
        messagesContainer.setAttribute('aria-label', 'Chat messages');
        messagesContainer.setAttribute('aria-live', 'polite');
        messagesContainer.setAttribute('aria-atomic', 'false');
        messagesContainer.tabIndex = 0;
        
        // Add empty state message
        var emptyMessage = document.createElement('div');
        emptyMessage.className = 'chat-empty-state';
        emptyMessage.textContent = 'Start a conversation by typing a message below.';
        messagesContainer.appendChild(emptyMessage);
        
        main.appendChild(messagesContainer);
        
        // Create input area
        var inputSection = this._createAccessibleInputSection();
        
        // Assemble the interface
        element.appendChild(header);
        element.appendChild(main);
        element.appendChild(inputSection);
        
        // Add skip link for keyboard navigation
        this._addSkipLink(element);
    }

    /**
     * Creates the accessible input section
     * @returns {HTMLElement} Input section element
     * @private
     */
    _createAccessibleInputSection() {
        var section = document.createElement('section');
        section.className = 'chat-input-section';
        section.setAttribute('role', 'form');
        section.setAttribute('aria-label', 'Send message');
        
        // Create form for proper semantics
        var form = document.createElement('form');
        form.className = 'chat-input-form';
        
        // Create label and textarea
        var label = document.createElement('label');
        label.htmlFor = 'chat-input';
        label.className = 'sr-only';
        label.textContent = 'Type your message';
        
        var textarea = document.createElement('textarea');
        textarea.id = 'chat-input';
        textarea.className = 'chat-input';
        textarea.placeholder = 'Type your message...';
        textarea.setAttribute('aria-label', 'Type your message');
        textarea.setAttribute('aria-describedby', 'input-help send-button');
        textarea.rows = 3;
        textarea.setAttribute('aria-multiline', 'true');
        
        // Create help text
        var helpText = document.createElement('div');
        helpText.id = 'input-help';
        helpText.className = 'sr-only';
        helpText.textContent = 'Press Ctrl+Enter to send, or click the send button';
        
        // Create send button
        var sendButton = document.createElement('button');
        sendButton.id = 'send-button';
        sendButton.type = 'submit';
        sendButton.className = 'chat-send-button';
        sendButton.setAttribute('aria-label', 'Send message');
        sendButton.textContent = 'Send';
        
        // Add character counter for accessibility
        var charCounter = document.createElement('div');
        charCounter.id = 'char-counter';
        charCounter.className = 'char-counter sr-only';
        charCounter.setAttribute('aria-live', 'polite');
        charCounter.textContent = '0 characters';
        
        // Assemble form
        form.appendChild(label);
        form.appendChild(textarea);
        form.appendChild(helpText);
        form.appendChild(sendButton);
        form.appendChild(charCounter);
        
        section.appendChild(form);
        
        // Bind form events
        this._bindInputEvents(form, textarea, sendButton, charCounter);
        
        return section;
    }

    /**
     * Binds input events with accessibility support
     * @param {HTMLElement} form - Form element
     * @param {HTMLElement} textarea - Textarea element
     * @param {HTMLElement} sendButton - Send button element
     * @param {HTMLElement} charCounter - Character counter element
     * @private
     */
    _bindInputEvents(form, textarea, sendButton, charCounter) {
        var self = this;
        
        // Form submit handler
        form.addEventListener('submit', function(event) {
            event.preventDefault();
            self._handleSendMessage(textarea);
        });
        
        // Keyboard shortcuts
        textarea.addEventListener('keydown', function(event) {
            // Ctrl+Enter to send
            if ((event.ctrlKey || event.metaKey) && event.keyCode === KeyCodes.ENTER) {
                event.preventDefault();
                self._handleSendMessage(textarea);
            }
            
            // Escape to clear
            if (event.keyCode === KeyCodes.ESCAPE) {
                textarea.value = '';
                self._updateCharCounter(charCounter, 0);
                self._announceMessage('Message cleared', 'polite');
            }
        });
        
        // Character counter
        textarea.addEventListener('input', function() {
            var length = textarea.value.length;
            self._updateCharCounter(charCounter, length);
            
            // Enable/disable send button
            sendButton.disabled = length === 0;
            sendButton.setAttribute('aria-disabled', length === 0 ? 'true' : 'false');
        });
        
        // Update button state initially
        sendButton.disabled = true;
        sendButton.setAttribute('aria-disabled', 'true');
    }

    /**
     * Handles sending a message
     * @param {HTMLElement} textarea - Textarea element
     * @private
     */
    _handleSendMessage(textarea) {
        var message = textarea.value.trim();
        
        if (message.length === 0) {
            this._announceMessage('Please enter a message before sending', 'assertive');
            textarea.focus();
            return;
        }
        
        var self = this;
        
        this.sendMessage(message).then(function(messageObj) {
            textarea.value = '';
            textarea.focus();
            
            var charCounter = _private.element.get(self).querySelector('#char-counter');
            if (charCounter) {
                self._updateCharCounter(charCounter, 0);
            }
            
            var sendButton = _private.element.get(self).querySelector('#send-button');
            if (sendButton) {
                sendButton.disabled = true;
                sendButton.setAttribute('aria-disabled', 'true');
            }
            
        }).catch(function(error) {
            self._announceMessage('Error sending message: ' + error.message, 'assertive');
            textarea.focus();
        });
    }

    /**
     * Updates character counter
     * @param {HTMLElement} charCounter - Character counter element
     * @param {number} length - Current character length
     * @private
     */
    _updateCharCounter(charCounter, length) {
        charCounter.textContent = length + ' character' + (length === 1 ? '' : 's');
    }

    /**
     * Updates message count for screen readers
     * @private
     */
    _updateMessageCount() {
        var messages = _private.state.get(this).messages;
        var messagesContainer = _private.element.get(this).querySelector('.chat-messages');
        
        if (messagesContainer) {
            messagesContainer.setAttribute('aria-label', 
                'Chat messages, ' + messages.length + ' message' + (messages.length === 1 ? '' : 's'));
        }
    }

    /**
     * Adds skip link for keyboard navigation
     * @param {HTMLElement} element - Main element
     * @private
     */
    _addSkipLink(element) {
        var skipLink = document.createElement('a');
        skipLink.href = '#chat-input';
        skipLink.className = 'skip-link';
        skipLink.textContent = 'Skip to message input';
        
        element.insertBefore(skipLink, element.firstChild);
    }

    /**
     * Sets up accessibility features
     * @private
     */
    _setupAccessibility() {
        var config = _private.config.get(this);
        
        if (config.enableAccessibility) {
            // Register with accessibility manager
            accessibility.registerComponent(this);
            
            // Create live region for announcements
            var liveRegion = accessibility.screenReader.createLiveRegion(
                'chat-interface-announcements', 
                'polite'
            );
            _private.liveRegion.set(this, liveRegion);
        }
    }

    /**
     * Sets up keyboard navigation
     * @private
     */
    _setupKeyboardNavigation() {
        var element = _private.element.get(this);
        if (!element) return;
        
        var keyboardNav = accessibility.keyboardNav;
        
        // Enable keyboard navigation for messages
        var messagesContainer = element.querySelector('.chat-messages');
        if (messagesContainer) {
            keyboardNav.createListNavigation(messagesContainer, '.chat-message', {
                orientation: 'vertical',
                circular: false
            });
        }
        
        // Store reference for cleanup
        _private.keyboardNav.set(this, keyboardNav);
    }

    /**
     * Sets up screen reader support
     * @private
     */
    _setupScreenReaderSupport() {
        // Screen reader support is handled through the accessibility utility
        // Additional component-specific setup can be added here
    }

    /**
     * Registers component with accessibility manager
     * @private
     */
    _registerWithAccessibilityManager() {
        accessibility.registerComponent(this);
    }

    /**
     * Announces a message to screen readers
     * @param {string} message - Message to announce
     * @param {string} [priority='polite'] - Announcement priority
     * @private
     */
    _announceMessage(message, priority) {
        var config = _private.config.get(this);
        
        if (config.announceMessages && config.enableAccessibility) {
            accessibility.announce(message, priority);
        }
    }

    /**
     * Scrolls to bottom of messages
     * @private
     */
    _scrollToBottom() {
        var autoScroll = _private.autoScroll.get(this);
        if (!autoScroll) return;
        
        var messagesContainer = _private.element.get(this).querySelector('.chat-messages');
        if (messagesContainer) {
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
    }

    /**
     * Updates message status
     * @param {Object} messageObj - Message object
     * @private
     */
    _updateMessageStatus(messageObj) {
        var messageEl = _private.element.get(this).querySelector('#message-' + messageObj.id);
        if (messageEl) {
            var statusEl = messageEl.querySelector('.message-status');
            if (statusEl) {
                statusEl.textContent = 'Status: ' + messageObj.status;
                
                if (messageObj.status === 'error') {
                    this._announceMessage('Message failed to send', 'assertive');
                }
            }
        }
    }

    /**
     * Simulates a response (replace with actual implementation)
     * @param {string} userMessage - User message
     * @returns {Promise<Object>} Response message
     * @private
     */
    _simulateResponse(userMessage) {
        var self = this;
        
        return new Promise(function(resolve) {
            setTimeout(function() {
                var responseObj = {
                    id: self._generateMessageId(),
                    content: 'This is a simulated response to: "' + userMessage + '"',
                    role: 'assistant',
                    timestamp: Date.now(),
                    status: 'received'
                };
                
                self._addMessageToChat(responseObj);
                self._announceMessage('New response received', 'polite');
                
                resolve(responseObj);
            }, 1000);
        });
    }

    /**
     * Generates a unique message ID
     * @returns {string} Message ID
     * @private
     */
    _generateMessageId() {
        return 'msg-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    }

    /**
     * Sets up the container
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    _setupContainer(container) {
        var element;
        
        if (typeof container === 'string') {
            element = document.querySelector(container);
            if (!element) {
                throw new Error('Container element not found: ' + container);
            }
        } else if (container && container.nodeType === Node.ELEMENT_NODE) {
            element = container;
        } else {
            throw new Error('Invalid container: must be an element or selector string');
        }
        
        _private.element.set(this, element);
    }

    /**
     * Binds component events
     * @private
     */
    _bindEvents() {
        // Component-level event binding
        // Additional events can be added here
    }

    /**
     * Validates constructor options
     * @param {Object} options - Options to validate
     * @private
     */
    _validateConstructorOptions(options) {
        if (!options.container) {
            throw new ValidationError('container', options.container, 
                { type: 'element', required: true });
        }
    }

    /**
     * Gets the component element
     * @returns {HTMLElement} Component element
     */
    getElement() {
        return _private.element.get(this);
    }

    /**
     * Destroys the component
     * @returns {Promise<void>}
     */
    destroy() {
        var self = this;
        
        return new Promise(function(resolve) {
            // Unregister from accessibility manager
            accessibility.unregisterComponent(self);
            
            // Clear timers
            var typingTimer = _private.typingTimer.get(self);
            if (typingTimer) {
                clearTimeout(typingTimer);
            }
            
            // Clear element
            var element = _private.element.get(self);
            if (element) {
                element.innerHTML = '';
            }
            
            resolve();
        });
    }
}

// Export accessible chat interface
export { ChatInterface };
export default ChatInterface;