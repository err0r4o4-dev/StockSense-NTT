/* global SwaggerUIBundle, SwaggerUIStandalonePreset */
(async () => {
  const specResponse = await fetch("/docs/swagger.json", { credentials: "same-origin" });
  if (!specResponse.ok) throw new Error("OpenAPI document could not be loaded.");
  const spec = await specResponse.json();
  const options = {
    spec,
    dom_id: "#swagger-ui",
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
    layout: "StandaloneLayout"
  };

  try {
    const response = await fetch("/docs/oauth-config.json", { credentials: "same-origin" });
    if (response.ok) {
      const config = await response.json();
      if (config.clientId && config.domain) {
        const domain = config.domain.replace(/\/$/, "");
        const scopes = Object.fromEntries((config.scopes || []).map((scope) => [scope, "Required Cognito access-token scope"]));
        spec.components.securitySchemes.cognitoOAuth = {
          type: "oauth2",
          flows: { authorizationCode: {
            authorizationUrl: `${domain}/oauth2/authorize`,
            tokenUrl: `${domain}/oauth2/token`,
            scopes
          } }
        };
        spec.security = [{ cognitoOAuth: config.scopes || [] }];
        options.oauth2RedirectUrl = `${window.location.origin}/docs/oauth2-redirect.html`;
        options.initOAuth = {
          clientId: config.clientId,
          scopes: (config.scopes || []).join(" "),
          usePkceWithAuthorizationCodeGrant: true
        };
      }
    }
  } catch (_) {
    // OAuth configuration is optional; BFF-session requests need no UI setup.
  }

  const ui = SwaggerUIBundle(options);
  if (options.initOAuth) ui.initOAuth(options.initOAuth);
  window.ui = ui;
})();
