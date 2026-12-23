const { Readable } = require('node:stream');
const async = require('async');
const { Connection, errors } = require('@elastic/elasticsearch');
const { hckFetch } = require('@hackolade/fetch');
const _ = require('lodash');

/** Chromium sends at most 6 requests at once to a host, and makes the others wait. */
const MAX_REQUESTS_AT_ONCE = 6;

/**
 * Sends the requests of the Elasticsearch client with hckFetch, which follows the proxy and trusts the certificates of the computer.
 */
class HckFetchConnection extends Connection {
	// Waiting here rather than in Chromium keeps that wait out of the request's timeout
	#queue = async.queue(async params => this.#send(params), MAX_REQUESTS_AT_ONCE);

	/**
	 * @param params {import('@elastic/elasticsearch/lib/Transport').TransportRequestParams}
	 * @param callback {(error: Error | null, response: Readable | null) => void}
	 * */
	request(params, callback) {
		this._openRequests++;
		this.#queue.push(params, (error, response = null) => {
			this._openRequests--;
			callback(error, response);
		});
	}

	async #send(params) {
		const { origin, path, method, headers, body, timeout } = this.buildRequestObject(params);
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeout);

		try {
			const response = await hckFetch(`${origin}${path}`, {
				method,
				// Chromium computes the content length and refuses a request that sets it
				headers: _.omit(headers, 'content-length'),
				// The client gives an empty text to a GET without a body, which fetch refuses
				body: body || null,
				signal: controller.signal,
				cache: 'no-store',
				// Chromium would send the username and password to the host it is redirected to
				redirect: 'error',
				// As in the client's own connection, the timeout does not cover the reading of the body
			}).finally(() => clearTimeout(timer));

			return await toNodeResponse(response);
		} catch (error) {
			throw controller.signal.aborted ? new errors.TimeoutError('Request timed out') : error;
		}
	}
}

/**
 * @param response {Response}
 * @return {Promise<Readable>}
 * */
const toNodeResponse = async response => {
	const body = Buffer.from(await response.arrayBuffer());

	return Object.assign(Readable.from(body), {
		statusCode: response.status,
		// fetch has already decompressed the body: the client must not do it again
		headers: {
			..._.omit(Object.fromEntries(response.headers), 'content-encoding'),
			'content-length': String(body.length),
		},
	});
};

module.exports = {
	HckFetchConnection,
};
