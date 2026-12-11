/**
 * Netlify serves `require-trusted-types-for 'script'` via public/_headers. React and Radix
 * assign HTML through the DOM; without a policy those assignments throw and the route
 * error boundary renders. Load this classic script before the module bundle.
 */
(function bootstrapTrustedTypes() {
  const fontStylesheet = document.querySelector(
    'link[rel="stylesheet"][media="print"][data-async-fonts]',
  );
  if (fontStylesheet instanceof HTMLLinkElement) {
    const applyFontStylesheet = () => {
      fontStylesheet.media = "all";
    };
    if (document.readyState === "complete") {
      applyFontStylesheet();
    } else {
      window.addEventListener("load", applyFontStylesheet, { once: true });
    }
  }

  if (typeof window === "undefined" || !window.trustedTypes?.createPolicy) {
    return;
  }

  const policy = {
    createHTML: (string) => string,
    createScript: (string) => string,
    createScriptURL: (string) => string,
  };

  for (const name of ["default", "inventoryms"]) {
    try {
      window.trustedTypes.createPolicy(name, policy);
    } catch {
      // Hot reload or a prior bootstrap may have already registered the policy.
    }
  }
})();
