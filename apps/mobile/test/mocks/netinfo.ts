const NetInfo = {
  addEventListener() {
    return () => {};
  },
  async fetch() {
    return { isConnected: true, isInternetReachable: true };
  },
};

export default NetInfo;
