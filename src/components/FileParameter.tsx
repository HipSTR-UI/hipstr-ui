import { Button, Heading, Text, VStack } from "@chakra-ui/react";
import { FC } from "react";
import { useTranslation } from "react-i18next";

type FileParameterProps = {
  label: string;
  value: string;
  properties?: Array<"openFile" | "openDirectory">;
  onChange: (path: string) => void;
};

export const FileParameter: FC<FileParameterProps> = ({ label, value, onChange, properties = ["openFile"] }) => {
  const { t } = useTranslation();

  return (
    <VStack gap="1" alignItems="flex-start">
      <Heading as="h3" size="sm">
        {label}
      </Heading>
      <Button
        size="sm"
        onClick={async () => {
          const result = await electron.selectFile({
            title: t("selectFileOrFolder"),
            buttonLabel: t("select"),
            properties,
          });
          if (result.canceled || !result.filePaths[0]) {
            return;
          }
          onChange(result.filePaths[0]);
        }}
      >
        {t("select")}
      </Button>
      {value && <Text fontSize="md">{value}</Text>}
    </VStack>
  );
};
