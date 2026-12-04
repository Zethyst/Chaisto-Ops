import React from 'react';
import { Animated, Modal, Platform, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { AlertProvider, showAlert } from '../AppAlert';

/**
 * The catalogue's "Add photo" opens an image picker from an alert button, and
 * on iOS that froze the app: a native view controller cannot be presented
 * while the alert's own modal is still being dismissed, so UIKit dropped the
 * picker and left a window eating every touch. The action has to wait for the
 * modal to actually be gone.
 */
function mount() {
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<AlertProvider><Text>app</Text></AlertProvider>); });

  const press = (label: string) => {
    const text: any = tree.root.findAll(
      (n: any) => typeof n.type === 'string' && n.type === 'Text'
        && n.children.includes(label),
    )[0];
    if (!text) throw new Error(`no button labelled "${label}" on screen`);
    let node: any = text.parent;
    while (node && typeof node.props?.onPress !== 'function') node = node.parent;
    if (!node) throw new Error(`"${label}" is not inside anything pressable`);
    act(() => { node.props.onPress(); });
  };

  const modal = () => tree.root.findByType(Modal);
  return { tree, press, modal };
}

beforeEach(() => {
  jest.useFakeTimers();
  // The show/dismiss animations run on the native driver, which no test
  // runtime has, so their completion callback never arrives and nothing under
  // test is reached. Run them through instantly — what matters here is what
  // happens after one finishes, not the tween itself.
  jest.spyOn(Animated, 'parallel').mockImplementation(((): any => ({
    start: (cb?: (r: { finished: boolean }) => void) => cb?.({ finished: true }),
  })) as any);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const open = (onPress: () => void) =>
  act(() => {
    showAlert({
      title: 'Product photo',
      buttons: [{ text: 'Take a photo', onPress }, { text: 'Cancel', style: 'cancel' }],
    });
  });

describe('on iOS', () => {
  it('holds the action back while the modal is still on screen', () => {
    const onPress = jest.fn();
    const { press } = mount();
    open(onPress);
    press('Take a photo');
    expect(onPress).not.toHaveBeenCalled();
  });

  it('runs it once the modal reports itself dismissed', () => {
    const onPress = jest.fn();
    const { press, modal } = mount();
    open(onPress);
    press('Take a photo');

    act(() => { modal().props.onDismiss(); });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('still runs it if that report never arrives', () => {
    const onPress = jest.fn();
    const { press } = mount();
    open(onPress);
    press('Take a photo');

    act(() => { jest.advanceTimersByTime(600); });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('never runs it twice when both paths fire', () => {
    const onPress = jest.fn();
    const { press, modal } = mount();
    open(onPress);
    press('Take a photo');

    act(() => { modal().props.onDismiss(); });
    act(() => { jest.advanceTimersByTime(1000); });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('hides the modal either way', () => {
    const { press, modal } = mount();
    open(jest.fn());
    press('Cancel');
    expect(modal().props.visible).toBe(false);
  });
});

describe('on Android', () => {
  const original = Platform.OS;
  beforeAll(() => { (Platform as any).OS = 'android'; });
  afterAll(() => { (Platform as any).OS = original; });

  it('runs the action straight away — there is nothing to wait for', () => {
    const onPress = jest.fn();
    const { press } = mount();
    open(onPress);
    press('Take a photo');
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
