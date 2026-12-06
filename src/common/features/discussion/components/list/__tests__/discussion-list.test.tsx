import { render } from "@testing-library/react";
import type { AgentMessage, Discussion } from "@/common/types/discussion";
import { DEFAULT_SETTINGS } from "@/core/config/settings";
import { useDiscussions } from "@/core/hooks/useDiscussions";
import { useMessages } from "@/core/hooks/useMessages";
import { DEFAULT_DISCUSSION_TITLE } from "@/core/utils/common.util";
import { DiscussionList } from "../discussion-list";

const mockDiscussionsManager = { update: jest.fn() };

jest.mock("@/core/presenter", () => ({ usePresenter: () => ({ discussions: mockDiscussionsManager }) }));
jest.mock("@/core/hooks/useAgents", () => ({ useAgents: () => ({ agents: [] }) }));
jest.mock("@/core/hooks/useDiscussions", () => ({ useDiscussions: jest.fn() }));
jest.mock("@/core/hooks/useMessages", () => ({ useMessages: jest.fn() }));
jest.mock("@/core/hooks/use-i18n", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("../discussion-list-header", () => ({ DiscussionListHeader: () => null }));
jest.mock("../discussion-item", () => ({ DiscussionItem: () => null }));

test("only titles the current discussion from its own first text message after switching", () => {
  const timestamp = new Date(0);
  const previous: Discussion = {
    id: "previous", title: "已有标题", topic: "", status: "active", settings: DEFAULT_SETTINGS,
    createdAt: timestamp, updatedAt: timestamp,
  };
  const next = { ...previous, id: "next", title: DEFAULT_DISCUSSION_TITLE };
  const discussions = [previous, next];
  const oldMessage: AgentMessage = {
    id: "old", discussionId: previous.id, agentId: "user", timestamp, type: "text", content: "旧讨论的第一条消息",
  };
  let currentDiscussion = previous;
  let messages = [oldMessage];
  jest.mocked(useDiscussions).mockImplementation(() => ({ discussions, currentDiscussion, isLoading: false, error: undefined }));
  jest.mocked(useMessages).mockImplementation(() => ({ messages, isLoading: false, error: undefined, addMessage: jest.fn() }));
  const { rerender } = render(<DiscussionList />);

  currentDiscussion = next;
  rerender(<DiscussionList />);
  expect(mockDiscussionsManager.update).not.toHaveBeenCalled();

  const nextMessage = { ...oldMessage, id: "new", discussionId: next.id, content: DEFAULT_DISCUSSION_TITLE };
  messages = [nextMessage];
  rerender(<DiscussionList />);
  expect(mockDiscussionsManager.update).not.toHaveBeenCalled();

  messages = [{ ...nextMessage, content: "当前讨论的第一条消息" }];
  rerender(<DiscussionList />);
  expect(mockDiscussionsManager.update).toHaveBeenCalledTimes(1);
  expect(mockDiscussionsManager.update).toHaveBeenCalledWith(next.id, { title: "当前讨论的第一条消息" });
});
