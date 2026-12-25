import * as log from './utils/log';
import {
  Blueprint,
  BlueprintListItem,
  CreateBlueprintRequest,
  Hierarchy,
  UpdateBlueprintRequest,
} from './types';

/** The v1 API caps `limit` at 100. */
const PAGE_SIZE = 100;

interface Page {
  total: number;
  has_more: boolean;
}

/** An HTTP error answer from the API, with its status. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Content goes as base64, as the CLI sends it: a proxy can refuse a body with code in it. */
function encodeContent<T extends { content?: string }>({ content, ...rest }: T) {
  return content === undefined
    ? rest
    : { ...rest, content_base64: Buffer.from(content, 'utf-8').toString('base64') };
}

export class LynxPromptClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(baseUrl: string, token: string) {
    // Strip trailing slash
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    log.debug(`${method} ${url}`);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'lynxprompt-action/1.0',
    };

    const response = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      // The token is for this server only
      redirect: 'manual',
    });

    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      const address = location ? new URL(location, url).origin : 'another address';
      throw new Error(
        `${new URL(url).origin} redirects to ${address}. If the server moved, set api-url to its new address.`,
      );
    }

    if (!response.ok) {
      const text = await response.text();
      throw new ApiError(
        response.status,
        `LynxPrompt API error: ${response.status} ${response.statusText} - ${text}`,
      );
    }

    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      return (await response.json()) as T;
    }

    throw new Error(
      `LynxPrompt API error: ${method} ${path} did not return JSON (content-type: ${contentType ?? 'none'})`,
    );
  }

  /**
   * Fetch every page of a v1 list endpoint. The API answers
   * `{ <key>: [...], total, limit, offset, has_more }`.
   */
  private async listAll<T>(path: string, key: string): Promise<T[]> {
    const items: T[] = [];
    for (;;) {
      const page = await this.request<Page & Record<string, unknown>>(
        'GET',
        `${path}?limit=${PAGE_SIZE}&offset=${items.length}`,
      );
      const batch = page[key];
      if (!Array.isArray(batch)) {
        throw new Error(
          `LynxPrompt API error: GET ${path} returned no "${key}" array`,
        );
      }
      items.push(...(batch as T[]));
      if (!page.has_more || batch.length === 0) return items;
    }
  }

  /**
   * List all blueprints of the authenticated user, every page.
   */
  async listBlueprints(): Promise<BlueprintListItem[]> {
    log.info('Fetching blueprints from LynxPrompt...');
    const result = await this.listAll<BlueprintListItem>(
      '/api/v1/blueprints',
      'blueprints',
    );
    log.info(`Found ${result.length} blueprint(s)`);
    return result;
  }

  /**
   * Get a single blueprint with its content.
   */
  async getBlueprint(id: string): Promise<Blueprint> {
    log.debug(`Fetching blueprint ${id}`);
    const result = await this.request<{ blueprint: Blueprint }>(
      'GET',
      `/api/v1/blueprints/${encodeURIComponent(id)}`,
    );
    return result.blueprint;
  }

  /**
   * Create a new blueprint.
   */
  async createBlueprint(data: CreateBlueprintRequest): Promise<Blueprint> {
    log.info(`Creating blueprint: ${data.name} (${data.type})`);
    const result = await this.request<{ blueprint: Blueprint }>(
      'POST',
      '/api/v1/blueprints',
      encodeContent(data),
    );
    return result.blueprint;
  }

  /**
   * Update an existing blueprint.
   */
  async updateBlueprint(
    id: string,
    data: UpdateBlueprintRequest,
  ): Promise<Blueprint> {
    log.info(`Updating blueprint ${id}: ${data.name ?? '(no name change)'}`);
    const result = await this.request<{ blueprint: Blueprint }>(
      'PUT',
      `/api/v1/blueprints/${encodeURIComponent(id)}`,
      encodeContent(data),
    );
    return result.blueprint;
  }

  /**
   * List all hierarchies (one per repository) of the authenticated user.
   */
  async listHierarchies(): Promise<Hierarchy[]> {
    return this.listAll<Hierarchy>('/api/v1/hierarchies', 'hierarchies');
  }

  /**
   * Create the hierarchy for a repository. The server returns the existing
   * one when this user already has a hierarchy with that repository_root.
   */
  async ensureHierarchy(name: string, repositoryRoot: string): Promise<Hierarchy> {
    const result = await this.request<{ hierarchy: Hierarchy }>(
      'POST',
      '/api/v1/hierarchies',
      { name, repository_root: repositoryRoot },
    );
    return result.hierarchy;
  }

  /**
   * Validate that the token is valid by making a list request. False only
   * when the server rejects the token (401, 403); an outage, a network error
   * or a URL that is not the API throws with its own message.
   */
  async validateToken(): Promise<boolean> {
    try {
      await this.request('GET', '/api/v1/blueprints?limit=1');
      return true;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        return false;
      }
      throw error;
    }
  }
}
