declare module 'selfsigned' {
  interface Attr {
    name: string;
    value: string;
  }
  interface GenOptions {
    days?: number;
    keySize?: number;
    algorithm?: string;
    extensions?: Array<{ name: string; altNames?: Array<{ type: number; value?: string; ip?: string }> }>;
  }
  const selfsigned: {
    generate(attrs: Attr[], opt?: GenOptions): Promise<{ private: string; public: string; cert: string }>;
  };
  export default selfsigned;
}
