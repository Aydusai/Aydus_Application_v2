/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // /projects lists every project (the Spaces page). A project itself lives at
  // /<slug>, served by the same route as a person's Board. The older
  // /projects/<slug>, /campaigns/<slug>, /divisions/<slug> and /sheets?c=<id>
  // links still work: the Spaces page forwards them to /<slug>.
  // Basic browser protections on every page: no framing by other sites
  // (clickjacking), no MIME sniffing, HTTPS only, and no referrer leaking
  // portal URLs to outside links.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/spaces", destination: "/sheets" },
      { source: "/projects", destination: "/sheets" },
      { source: "/projects/:slug", destination: "/sheets?space=:slug&k=LEGACY" },
      { source: "/campaigns/:slug", destination: "/sheets?space=:slug&k=CAMPAIGN" },
      { source: "/divisions/:slug", destination: "/sheets?space=:slug&k=DIVISION" },
    ];
  },
  // Google profile images (used as user avatars).
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" }
    ]
  },
  experimental: {
    // Next 15 defaults dynamic staleTime to 0, so every navigation refetches the
    // whole tree — including the portal layout's six queries — even when you're
    // going back to a page you just left. On a sleepy free-tier database that
    // reads as a click that didn't register.
    //
    // Holding the client router cache briefly makes repeat navigation instant.
    // It can't show stale data after an edit: every action calls
    // revalidatePath and the client calls router.refresh(), both of which
    // discard this cache.
    staleTimes: { dynamic: 30, static: 180 },
    // The new-hire intake form (/join) uploads Aadhaar, PAN and a photo,
    // up to 5 MB each, plus a signed agreement scan, in one submit; claims carry
    // up to 5 receipts. The default cap is 1 MB.
    serverActions: { bodySizeLimit: "24mb" }
  }
};

export default nextConfig;
