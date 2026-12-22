const { ConnectionType } = require('../enums/connectionTypeEnum');
const elasticsearch = require('@elastic/elasticsearch');
const { HckFetchConnection } = require('./hckFetchConnection');
const { assertExists } = require('../util/errorUtil');

class ElasticSearchClientFactory {
	/**
	 * @param protocol {string}
	 * @param host {string}
	 * @param port {number | string}
	 * @param path {string | undefined}
	 * @return {URL}
	 * @throws {Error}
	 * */
	static #buildUrl(protocol, host, port, path) {
		assertExists(protocol, 'protocol');
		assertExists(host, 'host');
		assertExists(port, 'port');
		const pathAsString = path ? String(path) : '';
		const pathNoStartSlash = pathAsString.startsWith('/') ? pathAsString.substring(1) : pathAsString;
		const urlAsString = `${protocol}://${host}:${port}/${pathNoStartSlash}`;
		return new URL(urlAsString);
	}

	/**
	 * @param connectionInfo {ConnectionInfo}
	 * @throws Error
	 * */
	static #applyDefaults(connectionInfo) {
		connectionInfo.protocol = connectionInfo.protocol || 'http';
		connectionInfo.connectionType = connectionInfo.connectionType || ConnectionType.DIRECT_CONNECTION;
	}

	/**
	 * @return {{
	 *     node: string,
	 * }}
	 * @throws {Error}
	 * */
	static #getNode(connectionInfo) {
		const { protocol, host, port, path } = connectionInfo;
		return {
			node: ElasticSearchClientFactory.#buildUrl(protocol, host, port, path).toString(),
		};
	}

	/**
	 * @return {{
	 *     nodes: Array<string>
	 * }}
	 * @throws {Error}
	 * */
	static #getNodes(connectionInfo) {
		const { protocol, hosts, path } = connectionInfo;
		assertExists((hosts || []).length, 'hosts length');

		return {
			nodes: hosts.map(hostConfig => {
				const { host, port } = hostConfig;
				return ElasticSearchClientFactory.#buildUrl(protocol, host, port, path).toString();
			}),
		};
	}

	/**
	 * @return {{
	 *     node?: string,
	 *     nodes?: Array<string>
	 * }}
	 * @throws {Error}
	 * */
	static #getNodeConfig(connectionInfo) {
		const { connectionType } = connectionInfo;
		if (connectionType === ConnectionType.DIRECT_CONNECTION) {
			return ElasticSearchClientFactory.#getNode(connectionInfo);
		} else if (connectionType === ConnectionType.REPLICA_SET_OR_SHARDED_CLUSTER) {
			return ElasticSearchClientFactory.#getNodes(connectionInfo);
		}
		throw new Error(`Unsupported connection type: ${connectionType}`);
	}

	/**
	 * @param connectionInfo {ConnectionInfo}
	 * @throws Error
	 * */
	static getByConnectionInfo(connectionInfo) {
		ElasticSearchClientFactory.#applyDefaults(connectionInfo);

		const { username, password } = connectionInfo;
		const nodeConfig = ElasticSearchClientFactory.#getNodeConfig(connectionInfo);
		return new elasticsearch.Client({
			Connection: HckFetchConnection,
			auth: {
				username,
				password,
			},
			...nodeConfig,
		});
	}
}

module.exports = {
	ElasticSearchClientFactory,
};
