describe('Jest globals', () => {
  test('allows ordinary stubs', () => {
    const send = jest.fn(() => 'sent');
    expect(send()).toBe('sent');
  });
});
