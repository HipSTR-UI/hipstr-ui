import { FC } from "react";
import { Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, Checkbox, VStack, Text } from "@chakra-ui/react";

type DeveloperOptionsModalProps = {
  isOpen: boolean;
  onClose: () => void;
  showIsoallelesTab: boolean;
  onToggleIsoalleles: (checked: boolean) => void;
  telemetryEnabled: boolean;
  onToggleTelemetry: (checked: boolean) => void;
};

export const DeveloperOptionsModal: FC<DeveloperOptionsModalProps> = ({
  isOpen,
  onClose,
  showIsoallelesTab,
  onToggleIsoalleles,
  telemetryEnabled,
  onToggleTelemetry,
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Developer Options</ModalHeader>
        <ModalBody pb="6">
          <VStack align="flex-start" spacing={3}>
            <Checkbox isChecked={showIsoallelesTab} onChange={(e) => onToggleIsoalleles(e.target.checked)}>
              Show isoalleles tab
            </Checkbox>
            <VStack align="flex-start" spacing={1}>
              <Checkbox isChecked={telemetryEnabled} onChange={(e) => onToggleTelemetry(e.target.checked)}>
                Enable anonymous crash reporting
              </Checkbox>
              <Text fontSize="xs" color="gray.600" pl={6}>
                Enabled by default; uncheck to disable for offline or casework installs. Scrubbed error reports do not
                include file paths or sample data.
              </Text>
            </VStack>
          </VStack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
};
