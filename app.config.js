// Base settings live in app.json. For trying the app in Expo Go without an
// Expo sign-in on the dev machine (npm run start:go:tailscale), drop the
// account / EAS project link: Expo Go refuses unsigned projects that carry it.
module.exports = ({ config }) => {
  if (process.env.EXPO_GO_ANONYMOUS !== "1") {
    return config;
  }
  const { eas: _eas, ...extra } = config.extra ?? {};
  const { owner: _owner, ...rest } = config;
  return { ...rest, extra };
};
