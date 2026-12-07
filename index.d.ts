import { Stats } from "fs";

declare const exactAny: unique symbol;
type ExactAny = typeof exactAny;
type ExactNullish<T> = T & (0 extends 1 & T ? never : null | undefined);

declare function directoryTree<
  TCustomFile extends Record<string, any> = Record<string, any>
>(
  path: string,
  options?: directoryTree.DirectoryTreeOptions | null,
  onEachFile?: directoryTree.DirectoryTreeCallback<TCustomFile> | null
): directoryTree.DirectoryTree<TCustomFile>;
declare function directoryTree<
  TCustomFile extends Record<string, any> = Record<string, any>,
  TCustomDir extends Record<string, any> = Record<string, any>,
  TCustomResult extends Record<string, any> = TCustomFile & TCustomDir
>(
  path: string,
  options: directoryTree.DirectoryTreeOptions | null | undefined,
  onEachFile: directoryTree.DirectoryTreeCallback<TCustomFile> | null | undefined,
  onEachDirectory: ExactAny
): directoryTree.DirectoryTree<TCustomResult>;
declare function directoryTree<
  TCustomFile extends Record<string, any> = Record<string, any>,
  TNullDir = null | undefined
>(
  path: string,
  options: directoryTree.DirectoryTreeOptions | null | undefined,
  onEachFile: directoryTree.DirectoryTreeCallback<TCustomFile> | null | undefined,
  onEachDirectory: ExactNullish<TNullDir>
): directoryTree.DirectoryTree<TCustomFile>;
declare function directoryTree<
  TCustomFile extends Record<string, any> = Record<string, any>,
  TCustomDir extends Record<string, any> = Record<string, any>,
  TCustomResult extends Record<string, any> = TCustomFile & TCustomDir
>(
  path: string,
  options: directoryTree.DirectoryTreeOptions | null | undefined,
  onEachFile: directoryTree.DirectoryTreeCallback<TCustomFile>,
  onEachDirectory: directoryTree.DirectoryTreeCallback<TCustomDir> | null | undefined
): directoryTree.DirectoryTree<TCustomResult>;
declare function directoryTree<
  TCustomDir extends Record<string, any> = Record<string, any>,
  TNullFile = null | undefined
>(
  path: string,
  options: directoryTree.DirectoryTreeOptions | null | undefined,
  onEachFile: ExactNullish<TNullFile>,
  onEachDirectory: directoryTree.DirectoryTreeCallback<TCustomDir> | null | undefined
): directoryTree.DirectoryTree<TCustomDir>;
declare function directoryTree<
  TCustomFile extends Record<string, any>,
  TCustomDir extends Record<string, any>,
  TCustomResult extends Record<string, any> = TCustomFile & TCustomDir
>(
  path: string,
  options?: directoryTree.DirectoryTreeOptions | null,
  onEachFile?: directoryTree.DirectoryTreeCallback<TCustomFile> | null,
  onEachDirectory?: directoryTree.DirectoryTreeCallback<TCustomDir> | null
): directoryTree.DirectoryTree<TCustomResult>;

export as namespace directoryTree;

declare namespace directoryTree {
  export type StatsDataKey = {
    [K in keyof Stats]: Stats[K] extends (...args: any[]) => any ? never : K;
  }[keyof Stats];

  export interface DirectoryTree<C extends Record<string, any> = Record<string, any>>
    extends Partial<Pick<Stats, StatsDataKey>> {
    path: string;
    name: string;
    size?: number;
    type: "directory" | "file";
    children?: DirectoryTree<C>[];
    extension?: string;
    isSymbolicLink?: boolean;
    truncated?: boolean;
    custom?: C;
  }

  export interface DirectoryTreeOptions {
    normalizePath?: boolean;
    exclude?: RegExp | readonly RegExp[];
    attributes?: readonly (StatsDataKey | "type" | "extension")[];
    extensions?: RegExp;
    /** Defaults to true in 3.x and false in 4.0.0. */
    followSymlinks?: boolean;
    stayInRoot?: boolean;
    maxEntries?: number;
    depth?: number;
  }

  export type DirectoryTreeCallback<TCustom extends Record<string, any> = Record<string, any>> = (
    item: DirectoryTree<TCustom>,
    path: string,
    stats: Stats
  ) => void;
}

export = directoryTree;
