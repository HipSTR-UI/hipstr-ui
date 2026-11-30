import React from "react";
import { Button, VStack, Text, useToast } from "@chakra-ui/react";
import { useSentry } from "../hooks/useSentry";

export const SentryTest: React.FC = () => {
  const { captureError, captureMessage, setTag } = useSentry();
  const toast = useToast();

  const testErrorCapture = () => {
    try {
      throw new Error("This is a test error for Sentry");
    } catch (error) {
      captureError(error as Error, {
        component: "SentryTest",
        action: "test-error-capture",
        test: true,
      });
      toast({
        title: "Error captured",
        description: "Check your Sentry dashboard if telemetry is enabled",
        status: "success",
        duration: 3000,
      });
    }
  };

  const testMessageCapture = () => {
    captureMessage("This is a test message for Sentry", "info");
    toast({
      title: "Message captured",
      description: "Check your Sentry dashboard if telemetry is enabled",
      status: "success",
      duration: 3000,
    });
  };

  const testTags = () => {
    setTag("test-tag", "test-value");
    setTag("component", "SentryTest");
    toast({
      title: "Tags set",
      description: "Tags have been set for Sentry",
      status: "success",
      duration: 3000,
    });
  };

  const testUnhandledError = () => {
    throw new Error("This is an unhandled error for testing");
  };

  return (
    <VStack spacing={4} p={4}>
      <Text fontSize="lg" fontWeight="bold">
        Sentry Test Component
      </Text>
      <Text fontSize="sm" color="gray.600">
        Use these buttons to test Sentry error tracking (only active when opt-in telemetry is enabled)
      </Text>

      <Button onClick={testErrorCapture} colorScheme="red">
        Test Error Capture
      </Button>

      <Button onClick={testMessageCapture} colorScheme="blue">
        Test Message Capture
      </Button>

      <Button onClick={testTags} colorScheme="purple">
        Test Tags
      </Button>

      <Button onClick={testUnhandledError} colorScheme="orange">
        Test Unhandled Error (Error Boundary)
      </Button>
    </VStack>
  );
};
