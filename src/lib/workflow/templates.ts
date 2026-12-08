import { TaskType } from "@/app/types/tasks";

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  targetSite: string;
  definition: string;
}

function buildLinearScrapeTemplate(params: {
  url: string;
  selector: string;
}): string {
  return JSON.stringify({
    nodes: [
      {
        id: "node-launch",
        type: "Node",
        position: { x: 100, y: 120 },
        dragHandle: ".drag-handle",
        data: {
          type: TaskType.LAUNCH_BROWSER,
          inputs: {
            "Website URL": params.url,
          },
        },
      },
      {
        id: "node-html",
        type: "Node",
        position: { x: 460, y: 120 },
        dragHandle: ".drag-handle",
        data: {
          type: TaskType.PAGE_TO_HTML,
          inputs: {},
        },
      },
      {
        id: "node-extract",
        type: "Node",
        position: { x: 820, y: 120 },
        dragHandle: ".drag-handle",
        data: {
          type: TaskType.EXTRACT_TEXT_FROM_ELEMENT,
          inputs: {
            Selector: params.selector,
          },
        },
      },
    ],
    edges: [
      {
        id: "edge-1",
        source: "node-launch",
        sourceHandle: "Web page",
        target: "node-html",
        targetHandle: "Web page",
        animated: true,
      },
      {
        id: "edge-2",
        source: "node-html",
        sourceHandle: "HTML",
        target: "node-extract",
        targetHandle: "HTML",
        animated: true,
      },
    ],
  });
}

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: "books-catalog-heading",
    name: "Books to Scrape — Catalog Heading",
    description:
      "Opens books.toscrape.com, captures the page HTML, and extracts the main catalog heading.",
    targetSite: "books.toscrape.com",
    definition: buildLinearScrapeTemplate({
      url: "https://books.toscrape.com",
      selector: ".page-header h1",
    }),
  },
  {
    id: "quotes-top-quote",
    name: "Quotes to Scrape — First Quote",
    description:
      "Opens quotes.toscrape.com and extracts the first featured quote text.",
    targetSite: "quotes.toscrape.com",
    definition: buildLinearScrapeTemplate({
      url: "https://quotes.toscrape.com",
      selector: ".quote:first-of-type .text",
    }),
  },
  {
    id: "books-travel-category",
    name: "Books to Scrape — Travel Books Heading",
    description:
      "Scrapes the Travel category page on books.toscrape.com and extracts the category title.",
    targetSite: "books.toscrape.com",
    definition: buildLinearScrapeTemplate({
      url: "https://books.toscrape.com/catalogue/category/books/travel_2/index.html",
      selector: ".page-header h1",
    }),
  },
];
