/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Google profile images (used as user avatars).
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" }
    ]
  }
};

export default nextConfig;
