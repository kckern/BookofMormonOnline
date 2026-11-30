import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import PictureWithOverlay from "../PictureWithOverlay";
import {
  ImageEditorError,
  blobToDataUrl,
  canvasToBlob,
  prepareWorkingImage,
} from "../imageEditorUtils";

const mockCropper = {
  getImageData: vi.fn(() => ({ ratio: 0.5 })),
  zoomTo: vi.fn(),
  rotate: vi.fn(),
  reset: vi.fn(),
  getCroppedCanvas: vi.fn(() => ({ canvas: true })),
};

vi.mock("react-cropper", () => ({ default: function MockCropper(props) {
  const MockReact = React;
  MockReact.useEffect(() => props.onInitialized(mockCropper), [props]);
  return <div data-testid="cropper" data-aspect={props.aspectRatio} />;
} }));

vi.mock("../imageEditorUtils", async () => {
  const actual = await vi.importActual("../imageEditorUtils");
  return {
    ...actual,
    prepareWorkingImage: vi.fn(),
    canvasToBlob: vi.fn(),
    blobToDataUrl: vi.fn(),
  };
});

const strings = {
  cancel: "Cancel",
  change_profile_photo: "Change profile photo",
  choose_group_image: "Choose group image",
  crop_image: "Crop image",
  crop_image_help: "Crop help",
  zoom: "Zoom",
  rotate_left: "Rotate left",
  rotate_right: "Rotate right",
  reset: "Reset",
  choose_another_image: "Choose another image",
  save_profile_photo: "Save profile photo",
  use_group_image: "Use group image",
  close_image_editor: "Close image editor",
  select_paste_drop_image: "Choose, drop, or paste an image",
  img_limits: "JPG or PNG, up to 25 MB.",
  processing_image: "Processing image…",
  saving_image: "Saving image…",
  image_type_unsupported: "Choose a JPG or PNG image.",
  image_upload_failed: "The image could not be saved.",
};

beforeEach(() => {
  global.dictionary = strings;
  mockCropper.getImageData.mockReturnValue({ ratio: 0.5 });
  mockCropper.zoomTo.mockClear();
  mockCropper.rotate.mockClear();
  mockCropper.reset.mockClear();
  mockCropper.getCroppedCanvas.mockReturnValue({ canvas: true });
  prepareWorkingImage.mockResolvedValue({ src: "blob:working", revoke: vi.fn() });
  canvasToBlob.mockResolvedValue(new Blob(["jpeg"], { type: "image/jpeg" }));
  blobToDataUrl.mockResolvedValue("data:image/jpeg;base64,dGVzdA==");
});

afterEach(() => {
  delete global.dictionary;
});

async function chooseImage() {
  fireEvent.change(document.querySelector(".imageEditor-fileInput"), {
    target: { files: [new File(["image"], "photo.jpg", { type: "image/jpeg" })] },
  });
  await screen.findByTestId("cropper");
  // Waiting for the cropper NODE is not enough. The node renders first; the
  // instance arrives afterwards, when MockCropper's effect calls
  // onInitialized -> setCropper(), and only the re-render that commits that
  // STATE enables the crop controls (`disabled={busy || !cropper}`).
  //
  // Clicking Save in that window does nothing at all: the button is still
  // disabled, so React never fires onClick, so save() is never called and
  // there is no error, no busy state and no closed dialog to notice. The test
  // then failed on a bare "onCommit called 0 times" a second later.
  //
  // This was genuinely intermittent — it needs the file-change flush and the
  // effect's state commit to land in separate ticks, which only happened under
  // CPU contention (reproduced 2 times in 25 runs with the box loaded).
  // Rotate left carries the same `!cropper` gate and its name is identical in
  // every test here, so it is the stable signal that the instance is live.
  // Core matcher, not toBeEnabled: this file deliberately imports no jest-dom.
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Rotate left" }).disabled).toBe(false)
  );
}

test("opens an accessible dialog and restores focus after Escape", async () => {
  render(<PictureWithOverlay kind="profile" fallbackUserId="alice" onCommit={vi.fn()} />);
  const trigger = screen.getByRole("button", { name: "Change profile photo" });
  trigger.focus();
  fireEvent.click(trigger);
  // ImageChanger is lazy-loaded by PictureWithOverlay, so the dialog arrives a tick later.
  expect((await screen.findByRole("dialog", { name: "Change profile photo" })).getAttribute("aria-modal")).toBe("true");

  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement === trigger).toBe(true);
});

test("uses a fixed-square crop and returns a bounded JPEG result", async () => {
  const onCommit = vi.fn().mockResolvedValue(undefined);
  render(<PictureWithOverlay kind="profile" fallbackUserId="alice" onCommit={onCommit} />);
  fireEvent.click(screen.getByRole("button", { name: "Change profile photo" }));
  await screen.findByRole("dialog");
  await chooseImage();

  expect(screen.getByTestId("cropper").getAttribute("data-aspect")).toBe("1");
  fireEvent.change(screen.getByRole("slider", { name: "Zoom" }), { target: { value: "1.5" } });
  expect(mockCropper.zoomTo).toHaveBeenCalledWith(0.75);
  fireEvent.click(screen.getByRole("button", { name: "Rotate left" }));
  expect(mockCropper.rotate).toHaveBeenCalledWith(-90);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save profile photo" })));
  await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1));
  expect(onCommit.mock.calls[0][0].dataUrl).toBe("data:image/jpeg;base64,dGVzdA==");
  expect(onCommit.mock.calls[0][0].file).toEqual(expect.objectContaining({ type: "image/jpeg" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("keeps the dialog open and shows an actionable validation error", async () => {
  prepareWorkingImage.mockRejectedValueOnce(new ImageEditorError("image_type_unsupported"));
  render(<PictureWithOverlay kind="profile" fallbackUserId="alice" onCommit={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Change profile photo" }));
  await screen.findByRole("dialog");
  fireEvent.change(document.querySelector(".imageEditor-fileInput"), {
    target: { files: [new File(["gif"], "photo.gif", { type: "image/gif" })] },
  });
  expect((await screen.findByRole("alert")).textContent).toBe("Choose a JPG or PNG image.");
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("group images use the group fallback and stage a File without a personal user id", async () => {
  const onCommit = vi.fn().mockResolvedValue(undefined);
  render(<PictureWithOverlay kind="group" fallbackUserId="alice" onCommit={onCommit} />);
  const avatar = document.querySelector(".editableImage-avatar");
  expect(avatar.getAttribute("src")).not.toContain("6384e2b2184bcbf58eccf10ca7a6563c");

  fireEvent.click(screen.getByRole("button", { name: "Choose group image" }));
  await screen.findByRole("dialog");
  await chooseImage();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Use group image" })));
  await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1));
  expect(onCommit.mock.calls[0][0].file.name).toBe("group-image.jpg");
});
