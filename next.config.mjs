import path from 'node:path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      const existingExternals = Array.isArray(config.externals)
        ? config.externals
        : config.externals
          ? [config.externals]
          : [];

      config.externals = [
        ...existingExternals,
        ({ context, request }, callback) => {
          if (request && /\.wasm(\?module)?$/.test(request)) {
            const cleanRequest = request.replace(/\?module$/, '');
            const resolvedPath = path.resolve(context, cleanRequest);
            return callback(null, `import ${resolvedPath}?module`);
          }
          return callback();
        },
      ];
    }

    return config;
  },
};

export default nextConfig;
