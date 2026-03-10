(function () {
  const toKebab = (value) => String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  function composeTestId (...parts) {
    return parts
      .flat()
      .map((part) => toKebab(part))
      .filter(Boolean)
      .join('-')
  }

  function setTestId (element, id) {
    if (!element || typeof element.setAttribute !== 'function') return element
    const normalized = toKebab(id)
    if (!normalized) return element
    element.setAttribute('data-testid', normalized)
    return element
  }

  function setOptionalTestId (element, id) {
    if (!id) return element
    return setTestId(element, id)
  }

  function entityTestId (prefix, entity, fallback = null) {
    const key = entity && typeof entity === 'object'
      ? (entity.guid || entity.id || entity.key || fallback)
      : (entity || fallback)

    return composeTestId(prefix, key)
  }

  const api = {
    composeTestId,
    setTestId,
    setOptionalTestId,
    entityTestId,
    toKebab
  }

  if (typeof window !== 'undefined') {
    window.TestId = api
  }
})()
