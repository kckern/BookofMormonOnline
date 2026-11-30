// Unit tests import modules that parse src/config/env.ts at load time, which requires the MySQL
// settings to be present. A CI runner (or any clean shell) has none, so give them harmless defaults.
// `||=` never overrides a real value, so running with the dev credentials loaded still hits the real
// (read-only) database for the integration tests.
process.env.MYSQL_HOST ||= 'unit-test-host';
process.env.MYSQL_USER ||= 'unit-test-user';
process.env.MYSQL_PASSWORD ||= 'unit-test-password';
