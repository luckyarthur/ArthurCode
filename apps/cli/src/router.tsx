import { createMemoryRouter } from "react-router";
import { RootLayout } from "./layouts/root-layout";
import { Home } from "./screens/home";
import { Llm } from "./screens/llm";
import { NotFound } from "./screens/not-found";

export const router = createMemoryRouter([
  {
    path: "/",
    element: <RootLayout />,
    children: [
      { index: true, element: <Home /> },
      { path: "llm", element: <Llm /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
