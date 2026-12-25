// The two query texts the early starter (src/early.ts) sends before the data layer has arrived. COPIES of Version and SchemaProbe in contract.ts (early.js is built
// alone and must not carry contract.ts: its template literals are not removable and add 12 KB); a test compares them with the contract's.
// No imports.

export const Version = `query Version {
  version {
    version
    hash
    build_time
  }
}`;

export const SchemaProbe = `query SchemaProbe {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      fields(includeDeprecated: true) { name args { name } type { ...TypeRef } }
      inputFields { name type { ...TypeRef } }
      interfaces { name }
    }
  }
}

fragment TypeRef on __Type {
  name
  ofType { name ofType { name ofType { name ofType { name } } } }
}`;
