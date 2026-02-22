// craco.config.js
module.exports = {
  webpack: {
    configure: (config) => {
      // Sembunyikan warning sourcemap react-datepicker yang berisik
      config.ignoreWarnings = [
        (warning) =>
          warning.module &&
          warning.module.resource &&
          warning.module.resource.includes("react-datepicker") &&
          warning.message.includes("Failed to parse source map"),
      ];
      return config;
    },
  },
  eslint: {
    enable: false,
  },
};
