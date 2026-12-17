import "react-native-gesture-handler/jestSetup";

jest.mock("react-native-svg", () => {
  const React = require("react");
  const { View } = require("react-native");

  const SvgXml = ({ testID }: { testID?: string }) => React.createElement(View, { testID });

  return {
    __esModule: true,
    SvgXml,
  };
});
