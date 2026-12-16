module.exports = {
  apps: [
    {
      name: "more",
      script: "node_modules/next/dist/bin/next",
      args: "start -H 127.0.0.1 -p 3000",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      env_production: {
        NODE_ENV: "production",
        MORE_DEMO_MODE: "0",
        PORT: "3000",
      },
    },
  ],
};
