/**
 * @fileoverview Shared factories for tree action buttons (run/copy/menu/etc).
 * Ensures consistent markup and accessibility across modules.
 */
(function () {
    if (typeof window === 'undefined') return;

    const DEFAULT_ICON_SIZE = 14;

    /**
     * @param {HTMLElement} button
     * @param {Object} options
     */
    function applyAttributes(button, options) {
        if (!options) return;
        const {
            title,
            ariaLabel,
            onClick,
            tabIndex,
            dataset
        } = options;

        if (title) button.title = title;
        if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
        if (typeof tabIndex === 'number') button.setAttribute('tabindex', String(tabIndex));
        if (onClick) button.setAttribute('onclick', onClick);
        if (dataset && typeof dataset === 'object') {
            Object.keys(dataset).forEach((key) => {
                const value = dataset[key];
                if (value !== undefined && value !== null) {
                    button.dataset[key] = value;
                }
            });
        }
    }

    /**
     * Create a generic action button with optional icon or text content.
     * @param {Object} options
     * @returns {HTMLButtonElement}
     */
    function createButton(options = {}) {
        const {
            className = '',
            iconSrc,
            iconAlt,
            iconSize = DEFAULT_ICON_SIZE,
            textContent
        } = options;

        const button = document.createElement('button');
        button.className = ['tree-item-action-btn', className].filter(Boolean).join(' ');
        try {
            const suffix = className
                ? String(className).split(/\s+/).filter(Boolean).join('-')
                : 'generic';
            window.TestId?.setTestId?.(button, `sidebar-tree-action-${suffix}-btn`);
        } catch (_) {}

        applyAttributes(button, options);

        if (iconSrc) {
            const img = document.createElement('img');
            img.src = iconSrc;
            img.style.cssText = `width: ${iconSize}px; height: ${iconSize}px;`;
            if (iconAlt) img.setAttribute('alt', iconAlt);
            button.appendChild(img);
        } else if (textContent !== undefined) {
            button.textContent = String(textContent);
        }

        return button;
    }

    function createRunButton(options = {}) {
        return createButton({
            ...options,
            className: ['tree-item-run-btn', options.className].filter(Boolean).join(' '),
            iconSrc: './modules/macros_ide/resources/img/play.svg',
            iconAlt: 'Run',
            tabIndex: typeof options.tabIndex === 'number' ? options.tabIndex : 0
        });
    }

    function createCopyButton(options = {}) {
        return createButton({
            ...options,
            className: ['tree-item-new-btn', options.className].filter(Boolean).join(' '),
            iconSrc: './modules/macros_ide/resources/img/plus_dark.svg',
            iconAlt: 'Copy',
            tabIndex: typeof options.tabIndex === 'number' ? options.tabIndex : 0
        });
    }

    window.UIFactories = window.UIFactories || {};
    window.UIFactories.treeActions = {
        createButton,
        createRunButton,
        createCopyButton
    };
})();
