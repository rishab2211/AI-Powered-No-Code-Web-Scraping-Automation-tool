import { ExecutionEnvironment } from "@/app/types/executor";
import { ExtractDataWithAiTask } from "../task/ExtractDataWithAI";
import prisma from "@/lib/prisma";
import { symmetricDecrypt } from "@/lib/encryption";
import { GoogleGenAI } from "@google/genai";
import { getGeminiModel } from "@/lib/env";

export async function ExtractDataWithAiExecutor(
  environment: ExecutionEnvironment<typeof ExtractDataWithAiTask>
): Promise<boolean> {
  try {
    const credentials = environment.getInput("Credentials");
    if (!credentials) {
      environment.log.error("input->credentials not found");
      return false;
    }

    const prompt = environment.getInput("Prompt");
    if (!prompt) {
      environment.log.error("input->prompt not found");
      return false;
    }

    const content = environment.getInput("Content");
    if (!content) {
      environment.log.error("input->content not found");
      return false;
    }

    const propertyName = environment.getInput("Property name");
    if (!propertyName) {
      environment.log.info("input->property name not provided");
    }

    // Get credentials from DB with ownership check
    const credential = await prisma.credential.findFirst({
      where: {
        id: credentials,
        userId: environment.userId,
      },
    });

    if (!credential) {
      environment.log.error("credential not found");
      return false;
    }

    const plainCredentialValue = symmetricDecrypt(credential.value);
    if (!plainCredentialValue) {
      environment.log.error("cannot decrypt credential");
      return false;
    }

    const ai = new GoogleGenAI({ apiKey: plainCredentialValue });
    const modelName = getGeminiModel();

    const systemInstruction =
      "You are a webscraper helper that extracts data from HTML or text. " +
      "You will be given a piece of text or HTML content as input and a prompt describing the data to extract. " +
      "Return ONLY the extracted data as a single JSON object (not an array), without extra words or markdown. " +
      "If no data is found, return an empty JSON object {}.";

    const combinedUserInput = `Prompt: ${prompt}\n\nContent:\n${content}`;

    environment.log.info(`Sending request to Gemini model '${modelName}'`);

    const response = await ai.models.generateContent({
      model: modelName,
      contents: combinedUserInput,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
      },
    });

    const aiResponseText = response.text ?? "{}";

    let propertyValue = "";
    if (propertyName) {
      try {
        const parsed = JSON.parse(aiResponseText);
        if (parsed && typeof parsed === "object" && propertyName in parsed) {
          const val = parsed[propertyName];
          propertyValue =
            typeof val === "string" ? val : JSON.stringify(val);
        }
      } catch {
        propertyValue = "";
      }
    }

    environment.log.info("Received response from AI.");
    if (response.usageMetadata) {
      environment.log.info(
        `Tokens sent : ${response.usageMetadata.promptTokenCount ?? 0}`
      );
      environment.log.info(
        `Response tokens : ${response.usageMetadata.candidatesTokenCount ?? 0}`
      );
    }

    environment.setOutput("Extracted data", aiResponseText);
    environment.log.info("Successfully set 'Extracted data' output");
    environment.setOutput("Property value", propertyValue);
    environment.log.info("Successfully set 'Property value' output");

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}
