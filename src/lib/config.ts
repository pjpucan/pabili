// All settings come from environment variables. See .env.example.

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export const config = {
  get appUrl() {
    return (env("APP_URL") || "http://localhost:3000").replace(/\/$/, "");
  },
  get adminKey() {
    return env("ADMIN_KEY") || (process.env.NODE_ENV === "production" ? "" : "demo-admin");
  },
  get paymentProvider(): "mock" | "paymongo" {
    return env("PAYMONGO_SECRET_KEY") ? "paymongo" : "mock";
  },
  paymongo: {
    get secretKey() {
      return env("PAYMONGO_SECRET_KEY");
    },
    get webhookSecret() {
      return env("PAYMONGO_WEBHOOK_SECRET");
    },
  },
  get deliveryProvider(): "mock" | "lalamove" {
    return env("LALAMOVE_API_KEY") && env("LALAMOVE_API_SECRET") ? "lalamove" : "mock";
  },
  lalamove: {
    get apiKey() {
      return env("LALAMOVE_API_KEY");
    },
    get apiSecret() {
      return env("LALAMOVE_API_SECRET");
    },
    get baseUrl() {
      return env("LALAMOVE_BASE_URL") || "https://rest.sandbox.lalamove.com";
    },
    get webhookToken() {
      return env("LALAMOVE_WEBHOOK_TOKEN");
    },
    get senderPhone() {
      return env("LALAMOVE_CONTACT_PHONE") || "+639170000000";
    },
  },
  messenger: {
    get pageToken() {
      return env("MESSENGER_PAGE_TOKEN");
    },
    get appSecret() {
      return env("MESSENGER_APP_SECRET");
    },
    get verifyToken() {
      return env("MESSENGER_VERIFY_TOKEN");
    },
    get graphVersion() {
      return env("MESSENGER_GRAPH_VERSION") || "v21.0";
    },
  },
};
